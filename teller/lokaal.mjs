// Proef op je eigen computer: node teller/lokaal.mjs, dan http://localhost:4331/beheer/
// Met een nagebootste accountdienst en voorbeeldcijfers. Luistert alleen op deze computer.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { generateKeyPairSync, sign } from 'node:crypto';
import { maak, geheugen, dagVan } from './teller.mjs';

const SITE = 'http://localhost:4331', INLOG = `${SITE}/nep-login`, opslag = geheugen();
let z = 7; const kans = () => (z = z * 16807 % 2147483647) / 2147483647, n = m => Math.round(m * (.6 + kans() * .8));
for (let i = 0; i < 150; i++) {
  const b = n(Math.max(2, 34 - i * .3)), v = Math.round(b * .55), g = n(v * 1.6), dag = { bezoekers: b, weergaven: n(b * 1.4), vergelijkers: v, vergelijkingen: g, advies: n(g * .12), fouten: kans() > .8 ? 1 : 0 };
  const verdeel = (som, o) => { let rest = som; const k = Object.keys(o); k.forEach((x, j) => { const w = j === k.length - 1 ? rest : Math.min(rest, Math.round(som * o[x])); rest -= w; if (w) dag[x] = w; }); };
  verdeel(b, { 'bron#Google': .46, 'bron#WhatsApp': .22, 'bron#LinkedIn': .08, 'bron#GitHub': .03, 'bron#Direct': 0 }); verdeel(b, { 'app#Telefoon': .71, 'app#Tablet': .04, 'app#Computer': 0 });
  verdeel(g, { 'win#trein': .52, 'win#penr': .09, 'win#auto': 0 }); verdeel(g, { 'reis#Enkel': .2, 'reis#Retour': 0 }); verdeel(g, { 'pers#2': .3, 'pers#3': .06, 'pers#4': .05, 'pers#1': 0 });
  for (const [k, som] of [['ub', b], ['uw', dag.weergaven], ['uv', g]]) verdeel(som, Object.fromEntries([...'07 08 09 10 11 12 13 14 15 16 17 18 19 20 21'.split(' ')].map(u => [`${k}#${u}`, .067])));
  await opslag.tel(dagVan(new Date(Date.now() - i * 864e5)), dag);
}
const env = { SITE, INLOG, ISSUER: INLOG, GEHEIM: 'alleen-voor-de-proef', CLIENT_ID: 'proef', CLIENT_SECRET: 'proef' };
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), codes = new Map(), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const haal = async (u, o) => {
  if (u.endsWith('jwks.json')) return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'proef' }] });
  const c = codes.get(new URLSearchParams(o.body).get('code')); if (!c) return new Response('', { status: 400 });
  const t = `${b({ alg: 'RS256', kid: 'proef' })}.${b({ iss: INLOG, aud: 'proef', token_use: 'id', sub: c.beheer ? 'beheerder' : 'bezoeker', nonce: c.nonce, email_verified: true, exp: Date.now() / 1000 + 300, ...(c.beheer && { 'cognito:groups': ['beheer'] }) })}`;
  return Response.json({ id_token: `${t}.${sign('RSA-SHA256', Buffer.from(t), privateKey).toString('base64url')}` });
};
const api = maak({ opslag, env, haal }), SOORT = { html: 'text/html; charset=utf-8', js: 'text/javascript', svg: 'image/svg+xml' };
http.createServer(async (q, r) => {
  const u = new URL(q.url, SITE);
  if (u.pathname === '/nep-login/oauth2/authorize') {
    const links = [['Beheerder', 1], ['Gewoon account', 0]].map(([naam, beheer]) => { const code = Math.random().toString(36).slice(2); codes.set(code, { beheer, nonce: u.searchParams.get('nonce') }); return `<p><a href="/api/terug?code=${code}&amp;state=${encodeURIComponent(u.searchParams.get('state'))}">${naam}</a>`; });
    r.writeHead(200, { 'content-type': SOORT.html }); return r.end(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Proeflogin</title><body style="font:18px sans-serif;padding:24px"><h1>Proeflogin</h1><p>Hier komt online de echte inlogpagina.</p>${links.join('')}`);
  }
  if (u.pathname === '/nep-login/logout') { r.writeHead(302, { location: '/beheer/' }); return r.end(); }
  if (u.pathname.startsWith('/api/')) {
    let body = ''; for await (const d of q) body += d;
    const a = await api({ rawPath: u.pathname, requestContext: { http: { method: q.method, sourceIp: '127.0.0.1' } }, headers: q.headers, queryStringParameters: Object.fromEntries(u.searchParams), body });
    if (u.pathname === '/api/cijfers' && a.statusCode === 200) a.body = JSON.stringify({ ...JSON.parse(a.body), proef: true });
    r.writeHead(a.statusCode, { ...a.headers, ...(a.cookies && { 'set-cookie': a.cookies }) }); return r.end(a.body);
  }
  if (/^\/(beheer|brandstofprijzen)$/.test(u.pathname)) { r.writeHead(301, { location: `${u.pathname}/` }); return r.end(); }
  const f = u.pathname.slice(1) + (u.pathname.endsWith('/') ? 'index.html' : '');
  if (!/^([a-z]+\/)?[a-z]+\.(html|js|svg)$/.test(f)) { r.writeHead(404); return r.end(); }
  try { const d = await readFile(new URL(`../${f}`, import.meta.url)); r.writeHead(200, { 'content-type': SOORT[f.split('.').at(-1)], 'cache-control': 'no-store' }); r.end(d); } catch { r.writeHead(404); r.end(); }
}).listen(4331, '127.0.0.1', () => console.log(`${SITE}/beheer/`));
