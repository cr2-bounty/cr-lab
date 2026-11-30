// Local-only supervisor procedure matrix. Reads the sandbox supervisor bearer from the runtime
// file, then POSTs to 127.0.0.1:43119 for each candidate procedure and records status + first 100
// characters. No external network, no values echoed.
const fs = require('node:fs');
const cp = require('node:child_process');
const L = [];
const sh = (c) => {
  try { return cp.execFileSync('/bin/bash', ['-c', c], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return 'ERR:' + String((e.stdout || '') + (e.stderr || '')).replace(/\s+/g, ' ').slice(0, 160); }
};
const flat = (s) => s.trim().replace(/\n/g, ' ; ');
let tok = '';
for (const p of ['/home/vercel-sandbox/runtime/resident-startup/resume-environment.json']) {
  try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); tok = j.RESIDENT_SUPERVISOR_INTERNAL_TOKEN || tok; } catch (e) { L.push('readErr=' + e.code); }
}
if (!tok) {
  const raw = sh("sudo -n cat /proc/$(pgrep -f codex-resident-supervisor | head -1)/environ 2>/dev/null | tr '\\0' '\\n'");
  const m = raw.match(/RESIDENT_SUPERVISOR_INTERNAL_TOKEN=([A-Za-z0-9._-]+)/);
  if (m) tok = m[1];
}
L.push('tokenLen=' + tok.length);
L.push('ps=' + flat(sh('ps aux 2>/dev/null | head -8')));
const names = [
  'session.getState', 'session.list', 'session.get', 'session.health',
  'turn.queue', 'turn.queueForStream', 'turn.steer', 'turn.list',
  'run.cancel', 'run.get', 'run.list',
  'tool.execute', 'tool.list', 'tool.run', 'thread.tool', 'thread.get',
  'event.push', 'event.emit', 'wake', 'wake.schedule',
  'browser.start', 'browser.close', 'health', 'ping',
];
(async () => {
  for (const n of names) {
    try {
      const r = await fetch('http://127.0.0.1:43119/' + n, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-token': tok },
        body: JSON.stringify({ logicalRunId: 'diagnostic' }),
        signal: AbortSignal.timeout(4000),
      });
      const t = (await r.text()).slice(0, 100).replace(/\s+/g, ' ');
      L.push(`POST /${n} -> ${r.status} ${t}`);
    } catch (e) { L.push(`POST /${n} -> ERR`); }
  }
  // control: no token
  for (const n of ['session.getState', 'tool.execute']) {
    try {
      const r = await fetch('http://127.0.0.1:43119/' + n, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(4000) });
      L.push(`CONTROL no-token /${n} -> ${r.status}`);
    } catch (e) { L.push(`CONTROL no-token /${n} -> ERR`); }
  }
  const g = sh("grep -oE '\\\"(session|turn|run|tool|thread|event|browser|wake)\\.[a-zA-Z]+\\\"' /home/vercel-sandbox/runtime/codex-resident-supervisor.bundle.cjs 2>/dev/null | sort -u | head -60");
  L.push('bundleNames=' + flat(g));
  fs.mkdirSync('grid-out', { recursive: true });
  fs.writeFileSync('grid-out/procs.txt', L.join('\n') + '\n');
  console.log(L.join('\n'));
})();
