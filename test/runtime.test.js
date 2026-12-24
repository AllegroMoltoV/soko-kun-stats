import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';

test('Workers accepts both GitHub requests without following redirects', async () => {
  const config = JSON.parse(readFileSync('wrangler.jsonc','utf8'));
  const script = `
    import {collect} from './core.js';
    export default {
      async fetch() {
        const modes = [];
        const target = {id:7,owner:'example',repo:'example'};
        await collect(target, 'dummy', async (url, options) => {
          // Construct the real workerd Request without transmitting credentials.
          modes.push(new Request(url, options).redirect);
          return Response.json(modes.length === 1 ? {id:7,private:false} : []);
        });
        return Response.json(modes);
      }
    };`;
  const mf = new Miniflare({workers:[{config:{
    name:'test',
    compatibilityDate:config.compatibility_date,
    compatibilityFlags:config.compatibility_flags,
    manifest:{mainModule:'index.js',modules:{
      'index.js':{type:'esm',contents:script},
      'core.js':{type:'esm',contents:readFileSync('src/core.js','utf8')}
    }}
  }}]});
  try {
    const response = await mf.dispatchFetch('http://localhost/');
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),['error','error']);
  } finally {
    await mf.dispose();
  }
});
