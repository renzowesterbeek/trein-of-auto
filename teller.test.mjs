import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { maak, geheugen, bronVan } from './teller/teller.mjs';

const env = { SITE: 'https://voorbeeld.test', GEHEIM: 'proef', INLOG: 'https://inlog.test', ISSUER: 'https://uitgever.test/pool', CLIENT_ID: 'app', CLIENT_SECRET: 'geheim', STIL: true };
const UA = 'Mozilla/5.0 (iPhone) Mobile Safari', paar = () => generateKeyPairSync('rsa', { modulusLength: 2048 }), echt = paar(), vals = paar(), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function opzet({ claim = {}, kop = {}, sleutel = echt.privateKey, ondertekend = true } = {}) {
  const opslag = geheugen(), klok = { t: new Date('2026-12-25T10:00:00Z') }, vragen = []; let nonce, poort = 0;
  const haal = async (u, o) => {
    vragen.push([u, o]);
    if (u.endsWith('jwks.json')) return Response.json({ keys: [{ ...echt.publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    const t = `${b({ alg: 'RS256', kid: 'k1', ...kop })}.${b({ iss: env.ISSUER, aud: 'app', token_use: 'id', sub: 'ik', nonce, email_verified: true, exp: +klok.t / 1000 + 60, 'cognito:groups': ['beheer'], ...claim })}`;
    return Response.json({ id_token: `${t}.${ondertekend ? sign('RSA-SHA256', Buffer.from(t), sleutel).toString('base64url') : ''}` });
  };
  const h = maak({ opslag, env, haal, nu: () => klok.t });
  const roep = (method, rawPath, x = {}) => h({ rawPath, requestContext: { http: { method } }, headers: x.headers ?? {}, cookies: x.cookies, queryStringParameters: x.q, body: x.body });
  const tel = (o, ip = '1.1.1.1', extra = {}) => roep('POST', '/api/tel', { headers: { origin: env.SITE, 'user-agent': UA, 'cloudfront-viewer-address': `${ip}:${1000 + poort++}`, ...extra }, body: JSON.stringify(o) });
  const inloggen = async (wijzig = {}) => {
    const l = await roep('GET', '/api/login'), u = new URL(l.headers.location), koek = l.cookies[0].split(';')[0]; nonce = u.searchParams.get('nonce');
    return roep('GET', '/api/terug', { q: { code: 'C', state: u.searchParams.get('state'), ...wijzig }, cookies: [koek] });
  };
  return { opslag, klok, roep, tel, inloggen, vragen };
}
const sessie = r => r.cookies.find(x => x.startsWith('__Host-toa=')).split(';')[0];

test('telt bezoekers één keer per dag en vergelijkingen steeds', async () => {
  const o = opzet();
  await o.tel({ s: 'open', b: 'www.google.nl' }); await o.tel({ s: 'open' }); await o.tel({ s: 'open', g: 'brandstof' }, '2.2.2.2');
  await o.tel({ s: 'vergelijk', w: 'trein', r: true, p: 2 }); await o.tel({ s: 'vergelijk', w: 'auto', r: false, p: 1 });
  const [{ n }] = await o.opslag.lees('2026-12-25', '2026-12-25');
  assert.deepEqual([n.bezoekers, n.weergaven, n.vergelijkingen, n.vergelijkers], [2, 3, 2, 1]);
  assert.deepEqual([n['bron#Google'], n['bron#Direct'], n['app#Telefoon'], n['win#trein'], n['reis#Enkel'], n['ub#11']], [1, 1, 2, 1, 1, 2]);
  assert.deepEqual([n['pag#Rekentool'], n['pag#Brandstofprijzen']], [2, 1]);
  o.klok.t = new Date('2026-12-25T23:30:00Z'); await o.tel({ s: 'open' }); // in Nederland al 26 december
  assert.equal((await o.opslag.lees('2026-12-26', '2026-12-26'))[0].n.bezoekers, 1);
});
test('bewaart geen adres, rit of onbekende velden en negeert bots en andere sites', async () => {
  const o = opzet();
  await o.tel({ s: 'open', b: '', van: 'Domplein', x: 1 }); await o.tel({ s: 'open' }, '3.3.3.3', { 'user-agent': 'Googlebot/2.1' }); await o.tel({ s: 'open' }, '4.4.4.4', { origin: 'https://ergens.test' }); await o.tel({ s: 'iets' }); await o.tel({ s: 'vergelijk', w: 'Domplein' });
  const [{ n }] = await o.opslag.lees('2026-12-25', '2026-12-25');
  assert.equal(n.bezoekers, 1); assert.doesNotMatch(JSON.stringify(n), /Domplein|1\.1\.1\.1/); assert.equal(n.vergelijkingen, undefined);
  assert.equal((await o.roep('POST', '/api/tel', { headers: { origin: env.SITE, 'user-agent': UA }, body: 'x'.repeat(900) })).statusCode, 204);
});
test('een zelf ingevuld x-forwarded-for maakt geen extra bezoeker', async () => {
  const o = opzet(); await o.tel({ s: 'open' }); await o.tel({ s: 'open' }, '1.1.1.1', { 'x-forwarded-for': '9.9.9.9' }); await o.tel({ s: 'open' }, '2001:db8::1'); await o.tel({ s: 'open' }, '2001:db8::1');
  assert.equal((await o.opslag.lees('2026-12-25', '2026-12-25'))[0].n.bezoekers, 2);
});
test('stopt na 200 meldingen van één bezoeker', async () => {
  const o = opzet(); for (let i = 0; i < 230; i++) await o.tel({ s: 'open' });
  assert.equal((await o.opslag.lees('2026-12-25', '2026-12-25'))[0].n.weergaven, 200);
});
test('bronnen krijgen een herkenbare naam', () => {
  assert.deepEqual(['www.google.com', '', 'voorbeeld.test', 'news.ov.nl', '<script>', 'notgoogle.evil'].map(x => bronVan(x, 'voorbeeld.test')), ['Google', 'Direct', 'Direct', 'news.ov.nl', 'Andere site', 'notgoogle.evil']);
});
test('alleen een beheerder ziet cijfers; een gewoon account komt wel binnen maar ziet niets', async () => {
  const o = opzet(); await o.tel({ s: 'open' });
  assert.equal((await o.roep('GET', '/api/cijfers')).statusCode, 401);
  const r = await o.inloggen(); assert.match(r.headers.location, /voorbeeld\.test\/beheer\/$/);
  const c = JSON.parse((await o.roep('GET', '/api/cijfers', { cookies: [sessie(r)], q: { dagen: '7' } })).body);
  assert.equal(c.totaal.bezoekers, 1); assert.equal(c.reeks.length, 7); assert.equal(c.reeks.at(-1).dag, '2026-12-25');
  assert.match(r.cookies.at(-1), /HttpOnly; Secure; SameSite=Lax/);
  const t = new URLSearchParams(o.vragen[0][1].body); assert.equal(t.get('client_id'), 'app'); assert.ok(t.get('code_verifier').length >= 43);
  for (const g of [undefined, [], ['gebruikers'], 'geen-beheer', ['Beheer']]) { const x = opzet({ claim: { 'cognito:groups': g } }), f = await x.roep('GET', '/api/cijfers', { cookies: [sessie(await x.inloggen())] }); assert.equal(f.statusCode, 403); assert.doesNotMatch(f.body, /totaal/); }
});
test('een vervalst of verkeerd inlogbewijs wordt geweigerd', async () => {
  const fout = [{ sleutel: vals.privateKey }, { ondertekend: false }, { kop: { alg: 'none' } }, { kop: { alg: 'HS256' } }, { kop: { kid: 'onbekend' } }, ...[{ iss: 'https://kwaad.test' }, { aud: 'andere-app' }, { token_use: 'access' }, { nonce: 'oud' }, { exp: 1 }, { email_verified: false }, { email_verified: 'false' }, { sub: '' }].map(claim => ({ claim }))];
  for (const x of fout) { const r = await opzet(x).inloggen(); assert.match(r.headers.location, /fout=login/, JSON.stringify(x.claim ?? x.kop)); assert.equal(r.cookies.length, 1); }
});
test('vervalste of verlopen sessies komen er niet in', async () => {
  const o = opzet(), r = await o.inloggen(), s = sessie(r), lees = c => o.roep('GET', '/api/cijfers', { cookies: [c] }).then(x => x.statusCode);
  assert.equal(await lees(s), 200); assert.equal(await lees('__Host-toa=a.b'), 401);
  const [p, h] = s.slice('__Host-toa='.length).split('.'), anders = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), wie: 'ander' })).toString('base64url'); assert.equal(await lees(`__Host-toa=${anders}.${h}`), 401);
  const l = (await o.roep('GET', '/api/login')).cookies[0].split(';')[0]; assert.equal(await lees(l.replace('toa-login', 'toa')), 401); // inlogkoekje is geen sessie
  for (const w of [{ state: 'fout' }, { code: '' }]) assert.match((await o.inloggen(w)).headers.location, /fout=login/);
  assert.equal((await o.roep('POST', '/api/uit', { headers: { origin: 'https://kwaad.test' } })).statusCode, 403);
  const u = await o.roep('POST', '/api/uit', { headers: { origin: env.SITE } }); assert.match(u.cookies[0], /__Host-toa=; .*Max-Age=0/); assert.match(JSON.parse(u.body).naar, /^https:\/\/inlog\.test\/logout/);
  o.klok.t = new Date('2026-12-25T22:00:01Z'); assert.equal(await lees(s), 401); // na twaalf uur
});
