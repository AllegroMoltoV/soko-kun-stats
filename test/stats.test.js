import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {rank,summarize,collect,date,shift} from '../src/core.js';
import worker,{observe} from '../src/index.js';
import {exportDay} from '../src/export.js';

const target={id:7,owner:'example-user',repo:'example'};
const day='2026-12-20';
const release={id:22,draft:false,prerelease:true,published_at:day,tag_name:'v1',
  assets:[{id:32,name:'example.zip',created_at:day,download_count:15}]};

function database() {
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync('migrations/0001_daily.sql','utf8'));
  sql.exec(readFileSync('migrations/0002_close_day.sql','utf8'));
  const db={
    prepare(query) {
      const stmt=sql.prepare(query);
      let values=[];
      const args=()=>query.includes('?1')?[Object.fromEntries(values.map((v,i)=>[String(i+1),v]))]:values;
      return {
        bind(...v){values=v;return this},
        run(){return stmt.run(...args())},
        first(){return stmt.get(...args())},
        all(){return {results:stmt.all(...args())}}
      };
    },
    batch(ops) {
      sql.exec('BEGIN');
      try {const results=ops.map(op=>op.all());sql.exec('COMMIT');return results}
      catch(error){sql.exec('ROLLBACK');throw error}
    }
  };
  return db;
}

test('same-name replacement is rejected before counting',async()=>{
  await assert.rejects(collect(target,'test',async()=>Response.json({id:8,private:false})));
});
test('latest valid baseline, ties, negative and missing',()=>{
  const targets=['b','a','c','d'].map((repo,id)=>({id,repo}));
  const rows=targets.flatMap(({id})=>[{repo:id,day,total:10},
    {repo:id,day:shift(day,-6),total:6},...(id===3?[]:[{repo:id,day:shift(day,-8),total:id===2?11:2}])]);
  assert.deepEqual(rank(targets,rows).map(x=>[x.repo,x.weekly]),[['a',8],['b',8],['c',0],['d',null]]);
});
test('atomic observations and shared export retain empty releases',async()=>{
  const db=database();
  const data=summarize([release,{...release,id:23,assets:[]},{draft:true}]);
  await observe(db,'obs',target,day,data);
  await observe(db,'audio',target,day,null);
  await assert.rejects(observe(db,'obs',{...target,id:10},day,data));
  db.prepare('INSERT INTO archive VALUES(1,?)').bind(day).run();
  await assert.rejects(observe(db,'obs',{...target,id:10},day,summarize([])), /Day already closed/);
  const result=await (await exportDay(db,day)).json();
  const sample=JSON.parse(readFileSync('contracts/day.json','utf8'));
  result.observations[0].observed_at=sample.observations[0].observed_at;
  result.daily.sort((a,b)=>b.warehouse.localeCompare(a.warehouse));
  result.editions.sort((a,b)=>Number(a.release)-Number(b.release));
  assert.deepEqual(result,sample);
  assert.equal(result.files[0].downloads,15);
  assert.equal((await exportDay(db,shift(day,1))).status,400);
});
test('private endpoint is closed by default and requires the designated Access app',async()=>{
  const request=new Request('https://stats.example/v1/daily');
  assert.equal((await worker.fetch(request,{},{})).status,404);
  assert.equal((await worker.fetch(request,{PI_AUDIENCE:'stats'},{access:{aud:'other'}})).status,403);
});
test('scheduled jobs tolerate a failed warehouse, replays and a missing repository',async()=>{
  const DB=database();
  DB.prepare("INSERT INTO publication VALUES('audio','2020-01-01',0)").run();
  const orig=globalThis.fetch;
  let calls=0, result;
  try {
    globalThis.fetch=async url=>{
      calls++;
      if(url.includes('missing'))return new Response(null,{status:404});
      return Response.json(url.endsWith('100')?[release]:{id:7,private:false});
    };
    const env={DB,WAREHOUSES:'obs,audio',GITHUB_TOKEN:'example',
      OBS:{targets(){throw new Error('unavailable')}},
      AUDIO:{targets:()=>[target,{...target,id:8,repo:'missing'}],publish(packet){result=packet}}};
    await worker.scheduled({},env);
    await worker.scheduled({},env);
    assert.equal(calls,4);
    assert.equal(result.entries.find(x=>x.id===7).total,15);
    assert.equal(result.entries.find(x=>x.id===8).total,null);
    assert.equal(result.generation,2);
    assert.equal(DB.prepare('SELECT count(*) AS n FROM archive').first().n,0);
    DB.prepare("INSERT INTO publication VALUES('obs','2020-01-01',0)").run();
    env.OBS={targets:()=>[target],publish(){}};
    await worker.scheduled({},env);
    assert.equal(DB.prepare('SELECT through FROM archive').first().through,shift(date(Date.now()),-1));
  } finally {globalThis.fetch=orig}
});
test('two independent candidate lists with 200 repositories each',()=>{
  for (const offset of [0,200]) {
    const targets=Array.from({length:200},(_,i)=>({id:offset+i,repo:'example-'+i}));
    const rows=targets.flatMap(t=>Array.from({length:16},(_,i)=>({repo:t.id,day:shift(day,-i),total:(16-i)*t.id})));
    assert.deepEqual(rank(targets,rows).slice(0,5).map(t=>t.id),[199,198,197,196,195].map(i=>i+offset));
  }
});


test('ordinary deployment resumes both catalogs after an explicit pause',async()=>{
  const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
  const {scripts}=JSON.parse(readFileSync('package.json','utf8'));
  assert.equal(scripts.deploy,'wrangler deploy');
  assert.equal(scripts['deploy:pause'],'wrangler deploy --var WAREHOUSES:paused');
  assert.deepEqual(config.triggers.crons,['*/15 * * * *']);
  assert.deepEqual(config.services.map(s=>[s.binding,s.service,s.entrypoint]).sort(),[
    ['AUDIO','audio-plugin-soko-kun-production','Statistics'],
    ['OBS','plugin-soko-kun-production','Statistics']
  ]);
  const DB=database(), received=[];
  const env={DB,GITHUB_TOKEN:'example',...config.vars};
  const today=date(Date.now());
  for (const key of ['obs','audio']) {
    DB.prepare('INSERT INTO publication VALUES(?,?,0)').bind(key,today).run();
    DB.prepare("INSERT INTO daily VALUES(?,?,?,5,'legacy')").bind(key,target.id,today).run();
    env[key.toUpperCase()]={targets:()=>[target],publish:p=>received.push([p.warehouse,p.generation])};
  }
  await worker.scheduled({},{...env,WAREHOUSES:'paused'});
  assert.deepEqual(received,[]);
  assert.equal(DB.prepare('SELECT count(*) AS n FROM archive').first().n,0);
  await worker.scheduled({},env);
  assert.deepEqual(received,[['obs',1],['audio',1]]);
});

test('GitHub metrics distinguish retries, shared observations, missing headers and exhausted quota',async t=>{
  const DB=database(), logs=[];
  const now=Date.now(), today=date(now);
  t.mock.method(Date,'now',()=>now);
  t.mock.method(console,'log',line=>logs.push(JSON.parse(line)));
  const errors=t.mock.method(console,'error',()=>{});
  const responses=[
    Response.json({id:7,private:false},{headers:{'x-ratelimit-remaining':'8'}}),
    Response.json([],{headers:{'x-ratelimit-remaining':'7'}}),
    new Response('sensitive',{status:403,headers:{'x-ratelimit-remaining':'0'}}),
    new Response('sensitive',{status:404,headers:{'x-ratelimit-remaining':'-1'}})
  ];
  const request=t.mock.method(globalThis,'fetch',async()=>{
    if (!responses.length) throw new Error('sensitive');
    return responses.shift();
  });
  const env={DB,WAREHOUSES:'obs,audio',GITHUB_TOKEN:'sensitive'};
  for (const key of ['obs','audio']) {
    DB.prepare('INSERT INTO publication VALUES(?,?,0)').bind(key,today).run();
    const ids=key==='obs'?[7,8]:[7,8,9];
    for (const id of ids) {
      const tried=key==='obs' && id===7 ? Date.parse(shift(today,-1)) : Date.parse(today)+id;
      DB.prepare('INSERT INTO attempts VALUES(?,?,?)').bind(key,id,tried).run();
    }
    env[key.toUpperCase()]={targets:()=>ids.map(id=>({...target,id,repo:'example-'+id})),publish(){}};
  }
  await worker.scheduled({},env);
  assert.equal(request.mock.callCount(),5);
  assert.deepEqual(logs.filter(row=>row.event==='github'),[
    {event:'github',warehouse:'obs',day:today,requests:3,responses:3,stopStatus:403,rateSamples:3,minRemaining:0,retries:1},
    {event:'github',warehouse:'audio',day:today,requests:2,responses:1,stopStatus:null,rateSamples:0,minRemaining:null,retries:2}
  ]);
  assert.doesNotMatch(JSON.stringify([logs,errors.mock.calls.map(c=>c.arguments)]),/sensitive/);
});
