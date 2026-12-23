import {date} from './core.js';

export async function exportDay(db,day) {
  const headers={'Cache-Control':'private, no-store'};
  const range = await db.prepare('SELECT (SELECT min(day) FROM daily) AS first, through FROM archive WHERE singleton=1').first();
  if (!range?.first) return new Response(null,{status:503,headers});
  if (!day) return Response.json({version:1,...range},{headers});
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || date(Date.parse(day))!==day
    || day<range.first || day>range.through) return new Response(null,{status:400,headers});
  const [daily,observations,editions,files] = (await db.batch([
    'SELECT warehouse,CAST(repo AS TEXT) AS repo,total,status FROM daily WHERE day=?',
    'SELECT CAST(repo AS TEXT) AS repo,total,slug,observed_at FROM observations WHERE day=?',
    'SELECT CAST(repo AS TEXT) AS repo, CAST(release AS TEXT) AS release,tag,published FROM editions WHERE day=?',
    'SELECT CAST(release AS TEXT) AS release,CAST(asset AS TEXT) AS asset,name,created,downloads FROM files WHERE day=?'
  ].map(sql=>db.prepare(sql).bind(day)))).map(r=>r.results);
  return Response.json({version:1,day,daily,observations,editions,files,
    counts:[daily,observations,editions,files].map(a=>a.length)}, {headers});
}
