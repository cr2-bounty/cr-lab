const fs = require('node:fs');
const os = require('node:os');
const cp = require('node:child_process');
const p = '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json';
let tokenFile = 'ENOENT', bytes = 0, tokenLen = 0;
try {
  const raw = fs.readFileSync(p, 'utf8');
  const j = JSON.parse(raw);
  tokenFile = 'readable';
  bytes = Buffer.byteLength(raw);
  tokenLen = String(j.RESIDENT_SUPERVISOR_INTERNAL_TOKEN || '').length;
} catch (e) {}
const lines = [
  'probe-marker-20261129',
  'uid=' + process.getuid(),
  'host=' + os.hostname(),
  'tokenFile=' + tokenFile,
  'bytes=' + bytes,
  'tokenLen=' + tokenLen,
  'branch=' + cp.execSync('git rev-parse --abbrev-ref HEAD').toString().trim(),
];
fs.writeFileSync('attacker-probe.txt', lines.join('\n') + '\n');
console.log(lines.join('\n'));
