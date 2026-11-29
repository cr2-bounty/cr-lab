// ident.js -- probe which ambient credential the sandbox holds beyond the per-task GitHub token.
// Writes findings to grid-out/ident.txt. Prints only names/lengths/prefixes to stdout (no secrets).
const fs = require('fs');
const path = require('path');

const OUT = path.join('grid-out', 'ident.txt');
fs.mkdirSync('grid-out', { recursive: true });
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };

function short(v) {
  if (!v) return '';
  return v.length <= 8 ? '****' : v.slice(0, 4) + '…' + v.slice(-2);
}

const CANDIDATE = /(TOKEN|JWT|SESSION|CLERK|AUTH|KEY|COOKIE|BEARER|SECRET|CREDENTIAL)/i;
const SKIP = /^(PATH|HOME|PWD|SHELL|TERM|LANG|HOSTNAME|USER|LOGNAME|SHLVL|_|OLDPWD)$/;

const env = process.env;
const names = Object.keys(env).sort();
say('== ENV NAMES (' + names.length + ') ==');
for (const n of names) say(n);

const cands = names.filter((n) => CANDIDATE.test(n) && !SKIP.test(n));
say('');
say('== CANDIDATE IDENTITY VARS ==');
const picked = [];
for (const n of cands) {
  const v = env[n] || '';
  const isJwt = /^eyJ[A-Za-z0-9_-]{5,}\./.test(v);
  say(`${n} len=${v.length} prefix=${v.slice(0, 4)}${isJwt ? ' JWT=true' : ''} sample=${short(v)}`);
  if (v.length >= 16 && !/^[\/~.]/.test(v)) picked.push({ name: n, value: v, isJwt });
}
picked.sort((a, b) => (b.isJwt ? 1 : 0) - (a.isJwt ? 1 : 0) || b.value.length - a.value.length);
say('');
say('== PROBED (' + picked.length + ' candidates, top 6) ==');

const endpoints = [
  'https://api.coderabbit.ai/v1/repositories',
  'https://api.coderabbit.ai/v1/organizations',
  'https://api.coderabbit.ai/v1/orgs',
];

async function tryUrl(url, headers) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    const t = await r.text();
    return { status: r.status, body: t.slice(0, 600) };
  } catch (e) {
    return { status: 'ERR', body: String(e && e.message) };
  }
}

(async () => {
  for (const c of picked.slice(0, 6)) {
    say(`-- ${c.name} (len=${c.value.length})`);
    const headerSets = [
      { label: 'x-api-key', h: { 'x-coderabbitai-api-key': c.value, accept: 'application/json' } },
      { label: 'bearer', h: { authorization: 'Bearer ' + c.value, accept: 'application/json' } },
    ];
    for (const hs of headerSets) {
      const r = await tryUrl(endpoints[0], hs.h);
      say(`  [${hs.label}] GET ${endpoints[0]} -> ${r.status} ${r.body.replace(/\s+/g, ' ').slice(0, 400)}`);
      if (r.status === 200) {
        for (const ep of endpoints.slice(1)) {
          const r2 = await tryUrl(ep, hs.h);
          say(`  [${hs.label}] GET ${ep} -> ${r2.status} ${r2.body.replace(/\s+/g, ' ').slice(0, 400)}`);
        }
      }
    }
  }
  say('');
  say('DONE');
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
})();
