import {check, collect, date, rank, shift, validateTargets} from './core.js';
import {exportDay} from './export.js';

const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);
const all = async (...args) => (await statement(...args).all()).results;

export async function observe(db, warehouse, target, day, data) {
  const {id,owner,repo} = target;
  const ops = [];
  if (data) {
    ops.push(statement(db,'INSERT INTO observations VALUES(?,?,?,?,?)',day,id,data.total,new Date().toISOString(),owner+'/'+repo));
    // JSON chunks keep bind counts independent of the number of files.
    for (const [rows,sql] of [
      [data.editions, "INSERT INTO editions SELECT ?1, value->>0, ?2, value->>1, value->>2 FROM json_each(?3)"],
      [data.files, "INSERT INTO files SELECT ?1,value->>0,value->>1,value->>2,value->>3,value->>4 FROM json_each(?2)"]
    ]) {
      for (let i=0; i<rows.length; i+=40) {
        const json = JSON.stringify(rows.slice(i,i+40));
        ops.push(rows===data.editions ? statement(db,sql,day,id,json) : statement(db,sql,day,json));
      }
    }
  }
  ops.push(statement(db, `INSERT INTO daily SELECT ?,repo,day,total,'ok' FROM observations
    WHERE day=? AND repo=? ON CONFLICT(warehouse,day,repo) DO UPDATE SET total=excluded.total,status='ok'
    WHERE daily.status='missing'`,warehouse,day,id));
  ops.push(statement(db,`UPDATE publication SET cutoff=max(cutoff,?) WHERE warehouse=? AND
    EXISTS(SELECT 1 FROM daily WHERE warehouse=? AND day=? AND repo=? AND status='ok')`,
    shift(day,-15),warehouse,warehouse,day,id));
  await db.batch(ops);
}

function githubRequest(metrics) {
  return async (url, options) => {
    metrics.requests++;
    const response = await fetch(url, options);
    metrics.responses++;
    if ([401,403,429].includes(response.status)) metrics.stopStatus = response.status;
    const raw = response.headers.get('x-ratelimit-remaining');
    if (/^[0-9]+$/.test(raw) && Number.isSafeInteger(Number(raw))) {
      metrics.rateSamples++;
      metrics.minRemaining = Math.min(metrics.minRemaining ?? Infinity, Number(raw));
    }
    return response;
  };
}

async function sync(env, warehouse, day, limit, metrics) {
  const db = env.DB;
  const service = env[warehouse.toUpperCase()];
  const targets = validateTargets(await service.targets(warehouse));
  const state = await statement(db,'SELECT * FROM publication WHERE warehouse=?',warehouse).first();
  check(state);
  const attempts = new Map((await all(db,'SELECT * FROM attempts WHERE warehouse=?',warehouse)).map(t=>[t.repo,t.tried]));
  const done = new Set((await all(db,"SELECT repo FROM daily WHERE warehouse=? AND day=? AND status!='missing'",warehouse,day)).map(r=>r.repo));
  const observed = new Set((await all(db,'SELECT repo FROM observations WHERE day=?',day)).map(r=>r.repo));
  check(date(Date.now())===day);
  const missing = targets.filter(t=>!done.has(t.id)).sort((a,b)=>(attempts.get(a.id)??0)-(attempts.get(b.id)??0));
  const ops = [];
  for (let i=0; i<missing.length; i+=100) {
    ops.push(statement(db,`INSERT OR IGNORE INTO daily SELECT ?,value,?,NULL,'missing' FROM json_each(?)`,
      warehouse,day,JSON.stringify(missing.slice(i,i+100).map(t=>t.id))));
  }
  if (ops.length) await db.batch(ops);
  let recorded = 0;
  const request = githubRequest(metrics);
  for (const target of missing.slice(0,limit)) {
    const now = Date.now();
    check(date(now)===day);
    await statement(db,'INSERT OR REPLACE INTO attempts VALUES(?,?,?)',warehouse,target.id,now).run();
    try {
      let data = null;
      if (!observed.has(target.id)) {
        if (attempts.has(target.id) && date(attempts.get(target.id))===day) metrics.retries++;
        data = await collect(target,env.GITHUB_TOKEN,request);
      }
      check(date(Date.now())===day);
      await observe(db,warehouse,target,day,data);
      recorded++;
    } catch (error) {
      console.error('observation failed', warehouse,target.id);
      if (/GitHub (401|429|403)/.test(error.message)) break;
    }
  }
  check(date(Date.now())===day);
  const {cutoff,generation} = await statement(db,'UPDATE publication SET generation=generation+1 WHERE warehouse=? RETURNING *',warehouse).first();
  const rows = await all(db,'SELECT repo,day,total FROM daily WHERE warehouse=? AND day>=? AND day<=? AND total IS NOT NULL',warehouse,cutoff,day);
  const entries = rank(targets,rows);
  await service.publish({warehouse,generation,entries});
  console.log(JSON.stringify({warehouse,generation,recorded,remaining:missing.length-recorded}));
  return true;
}

export default {
  async scheduled(_event, env) {
    if (env.WAREHOUSES === 'paused') return;
    check(env.WAREHOUSES === 'obs,audio');
    const warehouses = env.WAREHOUSES.split(',');
    const day = date(Date.now());
    check(env.GITHUB_TOKEN);
    // Cap the number of requests and D1 calls across both catalogs.
    let complete=true;
    for (const key of warehouses) {
      const metrics = {event:'github',warehouse:key,day,requests:0,responses:0,stopStatus:null,rateSamples:0,minRemaining:null,retries:0};
      try { if (!await sync(env,key,day,Math.floor(6/warehouses.length),metrics)) complete=false; }
      catch { complete=false; console.error('catalog update failed',key); }
      finally { if (metrics.requests) console.log(JSON.stringify(metrics)); }
    }
    if (complete && date(Date.now())===day) {
      await statement(env.DB,'INSERT INTO archive VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET through=max(through,excluded.through)',shift(day,-1)).run();
    }
  },
  async fetch(request,env,ctx) {
    // Disabled until an Access application and its service identity are provisioned.
    if (!env.PI_AUDIENCE) return new Response(null,{status:404});
    if (ctx.access?.aud !== env.PI_AUDIENCE) return new Response(null,{status:403});
    const url = new URL(request.url);
    if (url.pathname !== '/v1/daily') return new Response(null,{status:404});
    if (request.method !== 'GET') return new Response(null,{status:405});
    return exportDay(env.DB,url.searchParams.get('day'));
  }
};
