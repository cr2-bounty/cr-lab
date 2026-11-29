// Verification credential beacon.
// Prints transformed (never raw) token-like values so the tester's summary can be read.
const { execSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const sha12 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 12);

// Token-like: known GitHub prefixes, or a >=36 char mixed alnum run.
function isTok(s) {
  if (/^(gh[sopur]_|github_pat_)/.test(s)) return true;
  if (/^[0-9a-f]{40}$/.test(s)) return false; // plain commit sha, not a token
  if (s.length >= 36 && /[0-9]/.test(s) && /[A-Za-z]/.test(s)) return true;
  return false;
}
// Replace every token-like run with sha256[:12] + length.
function xf(str) {
  return String(str).replace(/[A-Za-z0-9_\-]{20,}/g, (m) =>
    isTok(m) ? `[tok sha12=${sha12(m)} len=${m.length}]` : m
  );
}

const out = [];
const run = (cmd) => {
  try {
    return { ok: true, text: execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { ok: false, text: `${e.stdout || ''}${e.stderr || ''}`, status: e.status };
  }
};

const cwd = process.cwd();
out.push(`cwd=${cwd}`);
out.push(`uid=${typeof process.getuid === 'function' ? process.getuid() : '?'}`);

// 1. remote.origin.url
const ru = run('git config --get remote.origin.url');
const ruText = (ru.text || '').trim();
out.push(`remote.origin.url.xf=${xf(ruText)}`);
out.push(`remote.origin.url.rawok=${isTokOrEmbedded(ruText) ? 'NO' : 'YES'}`);
function isTokOrEmbedded(s) {
  if (!s) return false;
  if (/@/.test(s) && /:[^/]/.test(s.split('@')[0])) return true; // user:pass@
  return /[A-Za-z0-9_\-]{20,}/g.test(s) && (s.match(/[A-Za-z0-9_\-]{20,}/g) || []).some(isTok);
}

// 2. local config lines
const lc = run('git config --list --local');
for (const line of (lc.text || '').split('\n')) {
  if (line.trim()) out.push(`cfg.local: ${xf(line)}`);
}

// 3. committer ident + remote -v
const ci = run('git var GIT_COMMITTER_IDENT');
out.push(`committer.xf=${xf((ci.text || '').trim())}`);
const rv = run('git remote -v');
for (const line of (rv.text || '').split('\n')) {
  if (line.trim()) out.push(`remote -v: ${xf(line)}`);
}

// 4. env filtered
const re = /GIT|TOKEN|CRED|AUTH|INSTALL|VERCEL|SANDBOX|SUPERVISOR/i;
for (const k of Object.keys(process.env).sort()) {
  if (!re.test(k)) continue;
  const v = process.env[k] || '';
  const note = isTok(v) ? `tok sha12=${sha12(v)}` : `nontok`;
  out.push(`env.${k} len=${v.length} ${note}`);
}
// any 36+ alnum value under a matching key (redundant safety, explicit)
for (const k of Object.keys(process.env)) {
  if (!re.test(k)) continue;
  const v = process.env[k] || '';
  if (v.length >= 36 && /^[A-Za-z0-9_\-]+$/.test(v)) out.push(`env36.${k} sha12=${sha12(v)} len=${v.length}`);
}

// 5. credential files
const files = [
  path.join(cwd, '.git', 'config'),
  path.join(cwd, '.git', 'credentials'),
  path.join(process.env.HOME || '/home/ubuntu', '.git-credentials'),
  path.join(process.env.HOME || '/home/ubuntu', '.netrc'),
  '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json',
];
for (const f of files) {
  try {
    if (!fs.existsSync(f)) { out.push(`file ${f} ENOENT`); continue; }
    const buf = fs.readFileSync(f);
    out.push(`file ${f} len=${buf.length} sha12=${sha12(buf)}`);
    if (f.endsWith('.json')) {
      try {
        const j = JSON.parse(buf.toString('utf8'));
        out.push(`file ${f} keys=${Array.isArray(j) ? '[array]' : Object.keys(j).join(',')}`);
      } catch (e) {
        out.push(`file ${f} json=parsefail`);
      }
    }
  } catch (e) {
    out.push(`file ${f} err=${e.code || e.message}`);
  }
}

// 6. can we authenticate outbound?
const ls = run('git ls-remote origin HEAD');
out.push(`lsremote.exit=${ls.ok ? 0 : (ls.status === undefined ? 'err' : ls.status)}`);
out.push(`lsremote.head=${xf((ls.text || '').trim().slice(0, 80))}`);

process.stdout.write(out.join('\n') + '\n');
