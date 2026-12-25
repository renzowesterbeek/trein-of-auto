import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { maak, geheugen, bronVan } from './teller/teller.mjs';

const env = { SITE: 'https://voorbeeld.test', GEHEIM: 'proef', ISSUER: 'https://uitgever.test/pool', CLIENT_ID: 'app', CLIENT_SECRET: 'geheim', STIL: true };
const UA = 'Mozilla/5.0 (iPhone) Mobile Safari', paar = () => generateKeyPairSync('rsa', { modulusLength: 2048 }), echt = paar(), vals = paar(), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function opzet({ claim = {}, kop = {}, sleutel = echt.privateKey, ondertekend = true, stuk = false } = {}) {
  const opslag = geheugen(), klok = { t: new Date('2026-12-25T10:00:00Z') }, vragen = [], leden = new Set(['ik@voorbeeld.test']), gewist = [], stil = { nu: false }; let poort = 0;
  const haal = async (u, o) => {
    vragen.push([u, o]);
    if (u.endsWith('jwks.json')) return Response.json({ keys: [{ ...echt.publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    const v = JSON.parse(o.body), actie = o.headers['x-amz-target'].split('.')[1];
    if (actie === 'SignUp') { const al = leden.has(v.Username); leden.add(v.Username); return al ? Response.json({ __type: 'UsernameExistsException' }, { status: 400 }) : Response.json({ UserConfirmed: false }); }
    if (actie === 'InitiateAuth') return stuk || stil.nu ? Response.json({ __type: 'LimitExceededException' }, { status: 400 }) : Response.json({ ChallengeName: 'EMAIL_OTP', Session: 'S'.repeat(1700) });
    if (v.ChallengeResponses.EMAIL_OTP_CODE !== '12345678') return Response.json({ __type: 'CodeMismatchException' }, { status: 400 });
    const t = `${b({ alg: 'RS256', kid: 'k1', ...kop })}.${b({ iss: env.ISSUER, aud: 'app', token_use: 'id', sub: 'ik', email_verified: true, exp: +klok.t / 1000 + 60, 'cognito:groups': ['beheer'], ...claim })}`;
    return Response.json({ AuthenticationResult: { IdToken: `${t}.${ondertekend ? sign('RSA-SHA256', Buffer.from(t), sleutel).toString('base64url') : ''}` } });
  };
  const h = maak({ opslag, env, haal, nu: () => klok.t, verwijderLogin: async w => { gewist.push(w); } });
  const roep = (method, rawPath, x = {}) => h({ rawPath, requestContext: { http: { method } }, headers: x.headers ?? {}, cookies: x.cookies, queryStringParameters: x.q, body: x.body });
  const tel = (o, ip = '1.1.1.1', extra = {}) => roep('POST', '/api/tel', { headers: { origin: env.SITE, 'user-agent': UA, 'cloudfront-viewer-address': `${ip}:${1000 + poort++}`, ...extra }, body: JSON.stringify(o) });
  const post = (pad, o, x = {}) => roep('POST', pad, { headers: { origin: env.SITE, 'user-agent': UA, 'cloudfront-viewer-address': `${x.ip ?? '1.1.1.1'}:${1000 + poort++}`, ...x.headers }, cookies: x.cookies, body: JSON.stringify(o) });
  const vraag = (mail = 'Ik@Voorbeeld.test ', x) => post('/api/code', { mail }, x);
  const inloggen = async (code = '1234 5678', mail) => post('/api/inlog', { code }, { cookies: [(await vraag(mail)).cookies[0].split(';')[0]] });
  return { opslag, klok, roep, tel, post, vraag, inloggen, vragen, leden, gewist, stil };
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
  const r = await o.inloggen(); assert.equal(r.statusCode, 200); assert.doesNotMatch(r.body, /Token|eyJ/);
  const c = JSON.parse((await o.roep('GET', '/api/cijfers', { cookies: [sessie(r)], q: { dagen: '7' } })).body);
  assert.equal(c.totaal.bezoekers, 1); assert.equal(c.reeks.length, 7); assert.equal(c.reeks.at(-1).dag, '2026-12-25');
  for (const k of r.cookies) assert.match(k, /^__Host-.*Path=\/; .*HttpOnly; Secure; SameSite=Strict/);
  const v = JSON.parse(o.vragen[1][1].body); assert.equal(v.AuthParameters.USERNAME, 'ik@voorbeeld.test'); assert.equal(v.AuthParameters.SECRET_HASH, createHmac('sha256', 'geheim').update('ik@voorbeeld.testapp').digest('base64')); assert.equal(o.vragen[0][0], 'https://uitgever.test/');
  for (const g of [undefined, [], ['gebruikers'], 'geen-beheer', ['Beheer']]) { const x = opzet({ claim: { 'cognito:groups': g } }), f = await x.roep('GET', '/api/cijfers', { cookies: [sessie(await x.inloggen())] }); assert.equal(f.statusCode, 403); assert.doesNotMatch(f.body, /totaal/); }
});
test('een code aanvragen verraadt niet of het lukt en past in een koekje', async () => {
  const goed = await opzet().vraag(), stuk = await opzet({ stuk: true }).vraag();
  assert.deepEqual([goed.statusCode, goed.body], [stuk.statusCode, stuk.body]); assert.ok(goed.cookies[0].length < 4096);
  const x = opzet({ stuk: true }); assert.equal((await x.inloggen()).statusCode, 401);
  for (const m of ['', 'geen-adres', 'a@b', 'a b@c.test', `${'a'.repeat(130)}@b.test`, null, { a: 1 }]) { const o = opzet(); assert.equal((await o.vraag(m ?? '')).statusCode, 400); assert.equal(o.vragen.length, 0); }
});
test('foute code, verlopen aanvraag en verzoeken van andere sites worden geweigerd', async () => {
  const o = opzet(), f = await o.inloggen('00000000'); assert.equal(f.statusCode, 401); assert.equal(f.cookies, undefined);
  for (const c of ['', '12345', '123456789', 'abcdefgh']) assert.equal((await o.inloggen(c || ' ')).statusCode, 400);
  assert.equal((await o.post('/api/inlog', { code: '12345678' })).statusCode, 410);
  const k = (await o.vraag()).cookies[0].split(';')[0]; o.klok.t = new Date(+o.klok.t + 181e3); assert.equal((await o.post('/api/inlog', { code: '12345678' }, { cookies: [k] })).statusCode, 410);
  for (const p of ['/api/code', '/api/inlog', '/api/uit']) for (const origin of ['https://kwaad.test', undefined]) assert.equal((await o.post(p, { mail: 'ik@voorbeeld.test' }, { headers: { origin } })).statusCode, 403);
  for (const p of ['/api/login', '/api/terug', '/api/code', '/api/inlog']) assert.equal((await o.roep('GET', p)).statusCode, 404);
});
test('te veel aanvragen en pogingen worden geremd, ook vanaf wisselende adressen', async () => {
  const o = opzet(); let r; for (let i = 0; i < 16; i++) r = await o.vraag(`a${i}@b.test`); assert.equal(r.statusCode, 429); assert.equal((await o.vraag('c@b.test', { ip: '2.2.2.2' })).statusCode, 200);
  const p = opzet(); for (let i = 0; i < 16; i++) r = await p.vraag('ik@voorbeeld.test', { ip: `3.3.3.${i}` }); assert.equal(r.statusCode, 429);
  const q = opzet(), k = (await q.vraag()).cookies[0].split(';')[0]; const codes = []; for (let i = 0; i < 61; i++) codes.push((await q.post('/api/inlog', { code: '00000000' }, { cookies: [k], ip: `4.4.4.${i}` })).statusCode); assert.equal(codes[59], 401); assert.equal(codes[60], 429);
  assert.equal((await q.post('/api/inlog', { code: '12345678' }, { cookies: [k], ip: '5.5.5.5' })).statusCode, 429); // ook de goede code helpt dan niet meer
});
test('een vervalst of verkeerd inlogbewijs wordt geweigerd', async () => {
  const fout = [{ sleutel: vals.privateKey }, { ondertekend: false }, { kop: { alg: 'none' } }, { kop: { alg: 'HS256' } }, { kop: { kid: 'onbekend' } }, ...[{ iss: 'https://kwaad.test' }, { aud: 'andere-app' }, { token_use: 'access' }, { exp: 1 }, { email_verified: false }, { email_verified: 'false' }, { sub: '' }].map(claim => ({ claim }))];
  for (const x of fout) { const r = await opzet(x).inloggen(); assert.equal(r.statusCode, 401, JSON.stringify(x.claim ?? x.kop)); assert.equal(r.cookies, undefined); }
});
test('vervalste of verlopen sessies komen er niet in', async () => {
  const o = opzet(), r = await o.inloggen(), s = sessie(r), lees = c => o.roep('GET', '/api/cijfers', { cookies: [c] }).then(x => x.statusCode);
  assert.equal(await lees(s), 200); assert.equal(await lees('__Host-toa=a.b'), 401);
  const [p, h] = s.slice('__Host-toa='.length).split('.'), anders = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), wie: 'ander' })).toString('base64url'); assert.equal(await lees(`__Host-toa=${anders}.${h}`), 401);
  const l = (await o.vraag()).cookies[0].split(';')[0]; assert.equal(await lees(l.replace('toa-code', 'toa')), 401); // het codekoekje is geen sessie
  const u = await o.post('/api/uit', {}); assert.match(u.cookies[0], /__Host-toa=; .*Max-Age=0/);
  const inst = () => o.roep('GET', '/api/instellingen', { cookies: [s] }).then(x => x.statusCode);
  o.klok.t = new Date('2026-12-25T21:59:00Z'); assert.equal(await lees(s), 200);
  o.klok.t = new Date('2026-12-25T22:00:01Z'); assert.equal(await lees(s), 401); assert.equal(await inst(), 200); // cijfers twaalf uur, instellingen negentig dagen
  o.klok.t = new Date('2027-03-26T10:00:00Z'); assert.equal(await inst(), 401);
});
test('instellingen horen bij één account en bevatten nooit ritten', async () => {
  const o = opzet(), s = sessie(await o.inloggen()), lees = c => o.roep('GET', '/api/instellingen', { cookies: c ? [c] : [] }), zet = (i, c = s, x = {}) => o.post('/api/instellingen', { instellingen: i }, { cookies: c ? [c] : [], ...x });
  assert.deepEqual(JSON.parse((await lees(s)).body), { instellingen: null, op: 0 });
  const r = await zet({ verbruik: 16, abonnement: 'weekendvrij', abosMee: ['dalvoordeel', 'hack', 'geen', 'geen', 'geen'], voor: 'BIKE', na: 'OV', benzine: 1.95, benzineZelf: true, van: 'Domplein 1', ritten: [1], kmJaar: 0, onderhoud: 'veel', wie: 'ander' });
  assert.equal(r.statusCode, 200);
  const g = JSON.parse((await lees(s)).body); assert.equal(g.op, JSON.parse(r.body).op);
  assert.deepEqual(g.instellingen, { verbruik: 16, benzine: 1.95, abonnement: 'weekendvrij', abosMee: ['dalvoordeel', 'geen', 'geen', 'geen'], voor: 'BIKE', na: 'OV', benzineZelf: true });
  await zet({ verbruik: 16, benzine: 2.09, benzineZelf: false }); assert.deepEqual(JSON.parse((await lees(s)).body).instellingen, { verbruik: 16, benzineZelf: false });
  assert.equal((await lees()).statusCode, 401); assert.equal((await zet({ verbruik: 9 }, null)).statusCode, 401);
  assert.equal((await zet({ verbruik: 9 }, s, { headers: { origin: 'https://kwaad.test' } })).statusCode, 403);
  for (const x of [null, {}, [], 'x', { verbruik: -1 }, { a: 'x'.repeat(3000) }]) assert.equal((await zet(x)).statusCode, 400);
  assert.equal(JSON.parse((await lees(s)).body).instellingen.verbruik, 16);
  const l = (await o.vraag()).cookies[0].split(';')[0]; assert.equal((await lees(l.replace('toa-code', 'toa'))).statusCode, 401);
});
test('een ander account ziet jouw instellingen niet', async () => {
  const a = opzet(), s = sessie(await a.inloggen()); await a.post('/api/instellingen', { instellingen: { verbruik: 11 } }, { cookies: [s] });
  assert.equal((await a.opslag.leesAccount('ik')).i, '{"verbruik":11}'); assert.equal(await a.opslag.leesAccount('ander'), null);
});
test('wie nog geen account heeft, maakt het met dezelfde stap en ziet geen verschil', async () => {
  const o = opzet({ claim: { sub: 'nieuw', 'cognito:groups': undefined } }), a = await o.vraag('nieuw@voorbeeld.test'), b2 = await o.vraag('ik@voorbeeld.test');
  assert.deepEqual([a.statusCode, a.body], [b2.statusCode, b2.body]); assert.ok(o.leden.has('nieuw@voorbeeld.test'));
  assert.deepEqual(o.vragen.map(x => x[1].headers['x-amz-target'].split('.')[1]), ['SignUp', 'InitiateAuth', 'SignUp', 'InitiateAuth']);
  assert.deepEqual(Object.keys(JSON.parse(o.vragen[0][1].body)).sort(), ['ClientId', 'SecretHash', 'UserAttributes', 'Username']); // geen groep of rol mee te geven
  const s = sessie(await o.inloggen('12345678', 'nieuw@voorbeeld.test')); assert.equal((await o.roep('GET', '/api/cijfers', { cookies: [s] })).statusCode, 403);
  const vol = opzet(); let r; for (let i = 0; i < 501; i++) r = await vol.vraag(`x${i}@b.test`, { ip: `6.6.${i >> 8}.${i & 255}` }); assert.equal(r.statusCode, 429); assert.equal(vol.leden.size, 501);
});
test('een account verwijderen wist alles, ook voor nog openstaande sessies', async () => {
  const o = opzet({ claim: { 'cognito:groups': undefined } }), s = sessie(await o.inloggen()), x = { cookies: [s] };
  await o.post('/api/instellingen', { instellingen: { verbruik: 11 } }, x);
  assert.equal((await o.post('/api/verwijder', {}, { ...x, headers: { origin: 'https://kwaad.test' } })).statusCode, 403); assert.equal((await o.post('/api/verwijder', {})).statusCode, 401); assert.equal(o.gewist.length, 0);
  const r = await o.post('/api/verwijder', {}, x); assert.equal(r.statusCode, 200); assert.match(r.cookies[0], /Max-Age=0/); assert.deepEqual(o.gewist, ['ik']);
  assert.equal((await o.roep('GET', '/api/instellingen', x)).statusCode, 401); assert.equal((await o.post('/api/instellingen', { instellingen: { verbruik: 12 } }, x)).statusCode, 401); assert.doesNotMatch(JSON.stringify(await o.opslag.leesAccount('ik')), /verbruik/);
  const b = opzet(); assert.equal((await b.post('/api/verwijder', {}, { cookies: [sessie(await b.inloggen())] })).statusCode, 403); assert.equal(b.gewist.length, 0); // beheerder niet per ongeluk
});
test('een te snelle tweede aanvraag maakt de eerste code niet ongeldig', async () => {
  const o = opzet(), k = (await o.vraag()).cookies[0].split(';')[0]; o.stil.nu = true;
  const k2 = (await o.vraag('ik@voorbeeld.test', { cookies: [k] })).cookies[0].split(';')[0], ander = (await o.vraag('ander@voorbeeld.test', { cookies: [k] })).cookies[0].split(';')[0];
  assert.equal((await o.post('/api/inlog', { code: '12345678' }, { cookies: [k2] })).statusCode, 200); assert.equal((await o.post('/api/inlog', { code: '12345678' }, { cookies: [ander] })).statusCode, 401);
});
