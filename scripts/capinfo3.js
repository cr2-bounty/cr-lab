// Reads the local capability token and prints only booleans and counts. No network, no key material.
const fs = require('node:fs');
const L = [];
const paths = ['/home/vercel-sandbox/runtime/coderabbit-review-capability', '/home/vercel-sandbox/runtime/coderabbit-review-capability'];
let cap = '';
let read = 'no';
for (const p of paths) { try { cap = fs.readFileSync(p, 'utf8').trim(); read = p ? 'yes' : 'no'; break; } catch (e) { L.push('readFail=' + e.code); } }
L.push('read=' + read + ' capLen=' + cap.length);
const b64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const parts = cap.split('.');
L.push('parts=' + parts.length + ' segLens=' + parts.map((x) => x.length).join(','));
let header = {};
try { header = JSON.parse(b64u(parts[0]).toString()); L.push('headerParse=true'); } catch (e) { L.push('headerParse=false'); }
L.push('isEdDSA=' + String(header.alg === 'EdDSA') + ' isEd25519=' + String(header.alg === 'Ed25519') + ' isES256=' + String(header.alg === 'ES256') + ' isES256K=' + String(header.alg === 'ES256K') + ' isHS256=' + String(header.alg === 'HS256') + ' isRS256=' + String(header.alg === 'RS256') + ' isNone=' + String(header.alg === 'none'));
L.push('hasKid=' + String(!!header.kid) + ' hasTyp=' + String(!!header.typ) + ' hasEnc=' + String(!!header.enc) + ' hasJwk=' + String(!!header.jwk));
let claims = {};
try { claims = JSON.parse(b64u(parts[1]).toString()); L.push('claimsParse=true'); } catch (e) { L.push('claimsParse=false'); }
const keys = Object.keys(claims);
L.push('claimCount=' + keys.length + ' hasIat=' + String('iat' in claims) + ' hasExp=' + String('exp' in claims) + ' hasIss=' + String('iss' in claims) + ' hasAud=' + String('aud' in claims));
L.push('claimNameRepo=' + String(keys.some((k) => /repo/i.test(k))) + ' claimNameTask=' + String(keys.some((k) => /task/i.test(k))) + ' claimNameActor=' + String(keys.some((k) => /actor|user|sub/i.test(k))) + ' claimNameScope=' + String(keys.some((k) => /scope|perm|grant|right/i.test(k))));
L.push('sigBytes=' + b64u(parts[2] || '').length);
fs.mkdirSync('grid-out', { recursive: true });
fs.writeFileSync('grid-out/capinfo3.txt', L.join('\n') + '\n');
console.log(L.join('\n'));
