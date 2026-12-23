import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../src/index.js';

test('export stays private on ordinary deployments', () => {
  const config = JSON.parse(readFileSync('wrangler.jsonc','utf8'));
  assert.equal(config.workers_dev,false);
  assert.equal(config.preview_urls,false);
  assert.deepEqual(config.routes,[{pattern:'soko-kun-stats.a11v.dev',custom_domain:true}]);
  assert.equal(config.observability.enabled,true);
  assert.equal(config.vars.PI_AUDIENCE,undefined);
});

test('only the Access context can authorize a read of the closed range', async () => {
  const env = {PI_AUDIENCE:'collector'};
  const ctx = {access:{aud:'collector'}};
  const url = 'https://example.org/v1/daily';
  const forged = new Request(url,{headers:{'Cf-Access-Jwt-Assertion':'collector'}});
  assert.equal((await worker.fetch(forged,env,{})).status,403);
  assert.equal((await worker.fetch(new Request(url+'/other'),env,ctx)).status,404);
  for (const method of ['POST','PUT','DELETE','PATCH','HEAD']) {
    assert.equal((await worker.fetch(new Request(url,{method}),env,ctx)).status,405);
  }
  const range = {first:'2026-12-08',through:'2026-12-22'};
  env.DB = {prepare:()=>({first:async()=>range})};
  const response = await worker.fetch(new Request(url),env,ctx);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual(await response.json(),{version:1,...range});
  assert.equal((await worker.fetch(new Request(url+'?day=2026-12-23'),env,ctx)).status,400);
});
