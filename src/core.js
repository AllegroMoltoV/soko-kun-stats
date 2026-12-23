export const date = ms => new Date(ms).toISOString().slice(0, 10);
export const shift = (day, n) => date(Date.parse(day) + n * 86400000);

export function check(ok) {
  if (!ok) throw new Error('Invalid statistics input');
}

export function validateTargets(items) {
  check(Array.isArray(items) && new Set(items.map(t => t.id)).size === items.length);
  for (const t of items) {
    check(Number.isSafeInteger(t.id) && t.id > 0 && /^[a-z0-9-]+$/i.test(t.owner)
      && /^[a-z0-9_.-]+$/i.test(t.repo) && !['.', '..'].includes(t.repo));
  }
  return items;
}

export function summarize(releases) {
  check(Array.isArray(releases) && releases.length <= 100);
  const editions = [], files = [];
  let total = 0;
  for (const r of releases) {
    if (r.draft === true) continue;
    check(r.draft === false && Number.isSafeInteger(r.id) && typeof r.tag_name === 'string'
      && typeof r.published_at === 'string' && Array.isArray(r.assets));
    editions.push([r.id, r.tag_name, r.published_at]);
    for (const a of r.assets) {
      const n = a.download_count ?? 0;
      check(Number.isSafeInteger(a.id) && typeof a.name === 'string' && typeof a.created_at === 'string'
        && Number.isSafeInteger(n) && n >= 0);
      total += n;
      files.push([a.id, r.id, a.name, a.created_at, n]);
    }
  }
  check(Number.isSafeInteger(total));
  return {total, editions, files};
}

// Keep the complete order. Each catalog applies the current listing policy before taking five.
export function rank(targets, rows) {
  const groups = new Map();
  for (const row of rows) {
    if (row.total === null) continue;
    if (!groups.has(row.repo)) groups.set(row.repo, []);
    groups.get(row.repo).push(row);
  }
  return targets.map(({id, repo}) => {
    const history = groups.get(id) ?? [];
    history.sort((a, b) => b.day.localeCompare(a.day));
    const latest = history[0];
    const base = latest && history.find(r => r.day <= shift(latest.day, -7));
    return {id, repo, day: latest?.day ?? null, total: latest?.total ?? null,
      weekly: base ? Math.max(0, latest.total - base.total) : null};
  }).sort((a,b) => (b.weekly ?? -1) - (a.weekly ?? -1) || a.repo.localeCompare(b.repo));
}

export async function collect(target, token, request = fetch) {
  check(token);
  const get = async path => {
    const response = await request('https://api.github.com/repos/' + target.owner + '/' + target.repo + path, {
      headers: {'User-Agent':'soko-kun-stats', Accept:'application/vnd.github+json', Authorization:'Bearer ' + token},
      signal: AbortSignal.timeout(12000), redirect:'error'
    });
    if (!response.ok) throw new Error('GitHub ' + response.status);
    return response.json();
  };
  const info = await get('');
  check(info.id === target.id && info.private === false);
  return summarize(await get('/releases?per_page=100'));
}
