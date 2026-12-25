// Telt bezoek zonder cookies en zonder ritten. Regelt ook het inloggen; de cijfers zijn alleen voor accounts met de rol beheer.
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';

const DAG = 864e5, SESSIE = 90 * 86400, BEHEER = 12 * 3600e3; // ingelogd blijven voor je instellingen: 90 dagen; de cijfers zien: 12 uur
const b64 = x => Buffer.from(x).toString('base64url');
export const dagVan = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const uurVan = d => d.toLocaleString('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hour12: false }).slice(0, 2);

const BRONNEN = [[/(^|\.)google\./, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/duckduckgo\.com$/, 'DuckDuckGo'], [/ecosia\.org$/, 'Ecosia'], [/whatsapp/, 'WhatsApp'], [/linkedin|lnkd\.in/, 'LinkedIn'], [/facebook|fb\.me/, 'Facebook'], [/instagram/, 'Instagram'], [/reddit/, 'Reddit'], [/github/, 'GitHub'], [/chatgpt|openai/, 'ChatGPT'], [/claude\.ai/, 'Claude'], [/^t\.co$|^x\.com$|twitter/, 'X']];
export function bronVan(host, eigen) {
  host = String(host ?? '').toLowerCase().replace(/^www\./, '');
  if (!host || host === eigen) return 'Direct';
  if (!/^[a-z0-9.-]{3,60}$/.test(host) || !host.includes('.')) return 'Andere site';
  return BRONNEN.find(([r]) => r.test(host))?.[1] ?? host;
}
const BOT = /bot|crawl|spider|slurp|headless|preview|lighthouse|monitor|curl|wget|python|axios|node-fetch/i;
const apparaat = ua => /ipad|tablet/i.test(ua) ? 'Tablet' : /mobi|iphone|android/i.test(ua) ? 'Telefoon' : 'Computer';

// Alleen deze instellingen gaan naar een account, binnen redelijke grenzen. Ritten en adressen horen er niet bij.
const GRENS = { verbruik: [.1, 200], benzine: [0, 20], slijtage: [0, 50], onderhoud: [0, 1e6], onderhoudKm: [0, 100], afschrijving: [0, 1e6], kmJaar: [1, 1e6], spitsExtra: [0, 500], parkeerMin: [0, 600], fietsMax: [0, 600] };
const ABOS = ['geen', 'dalvoordeel', 'weekendvrij', 'weekendvrijdal', 'dalvrij', 'altijdvrij'];
export function schoon(x) {
  const uit = {}; if (!x || typeof x !== 'object') return uit;
  for (const [k, [a, b]] of Object.entries(GRENS)) if (typeof x[k] === 'number' && x[k] >= a && x[k] <= b) uit[k] = x[k];
  if (ABOS.includes(x.abonnement)) uit.abonnement = x.abonnement;
  if (Array.isArray(x.abosMee)) uit.abosMee = x.abosMee.slice(0, 4).map(a => ABOS.includes(a) ? a : 'geen');
  if (['WALK', 'BIKE'].includes(x.voor)) uit.voor = x.voor; if (['WALK', 'BIKE', 'OV'].includes(x.na)) uit.na = x.na;
  if (typeof x.benzineZelf === 'boolean') uit.benzineZelf = x.benzineZelf;
  if (uit.benzineZelf !== true) delete uit.benzine; // dan geldt de prijs van het CBS
  return uit;
}

export function maak({ opslag, env, haal = fetch, nu = () => new Date(), verwijderLogin = async () => {} }) {
  const site = new URL(env.SITE), eigen = site.hostname.replace(/^www\./, '');
  const teken = x => createHmac('sha256', env.GEHEIM).update(x).digest('base64url');
  const verpak = (soort, o, sec) => { const p = b64(JSON.stringify({ ...o, soort, tot: +nu() + sec * 1000 })); return `${p}.${teken(p)}`; };
  const open = (soort, s) => {
    const [p, h] = String(s ?? '').split('.'); if (!p || !h) return null;
    const a = Buffer.from(h), b = Buffer.from(teken(p)); if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const o = JSON.parse(Buffer.from(p, 'base64url')); return o.soort === soort && o.tot > +nu() ? o : null;
  };
  const koek = (naam, w, sec) => `__Host-${naam}=${w}; Path=/; Max-Age=${sec}; HttpOnly; Secure; SameSite=Strict`;
  const uit = (statusCode, body, extra = {}) => ({ statusCode, headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...extra.headers }, ...(extra.cookies && { cookies: extra.cookies }), body: body == null ? '' : JSON.stringify(body) });
  const ipVan = (e, h) => h['cloudfront-viewer-address']?.replace(/:\d+$/, '') ?? e.requestContext?.http?.sourceIp ?? ''; // x-forwarded-for kan een bezoeker zelf invullen

  async function tel(e, h) {
    const ua = h['user-agent'] ?? '';
    if (h.origin !== site.origin || !ua || BOT.test(ua)) return uit(204);
    const tekst = e.isBase64Encoded ? Buffer.from(e.body ?? '', 'base64').toString() : e.body ?? ''; if (tekst.length > 500) return uit(204);
    let x; try { x = JSON.parse(tekst); } catch { return uit(204); }
    const t = nu(), dag = dagVan(t), ip = ipVan(e, h);
    // Een bezoeker is een code die alleen vandaag geldt. Het zout verdwijnt na twee dagen; daarna is de code nergens meer toe te herleiden.
    const wie = createHash('sha256').update(`${await opslag.zout(dag)}|${ip}|${ua}`).digest('base64url').slice(0, 22);
    if (await opslag.aantal(dag, wie) > 200) return uit(204);
    const n = {}, plus = k => { n[k] = 1; };
    if (x?.s === 'open') {
      plus('weergaven'); plus(`uw#${uurVan(t)}`); plus(x.g === 'brandstof' ? 'pag#Brandstofprijzen' : 'pag#Rekentool');
      if (await opslag.eerste(dag, wie, 'open')) { plus('bezoekers'); plus(`ub#${uurVan(t)}`); plus(`bron#${bronVan(x.b, eigen)}`); plus(`app#${apparaat(ua)}`); }
    } else if (x?.s === 'vergelijk' && ['trein', 'auto', 'penr'].includes(x.w)) {
      plus('vergelijkingen'); plus(`uv#${uurVan(t)}`); plus(`win#${x.w}`); plus(x.r ? 'reis#Retour' : 'reis#Enkel');
      if ([1, 2, 3, 4, 5].includes(x.p)) plus(`pers#${x.p}`);
      if (await opslag.eerste(dag, wie, 'vergelijk')) plus('vergelijkers');
    } else if (x?.s === 'advies') plus('advies'); else if (x?.s === 'fout') plus('fouten'); else return uit(204);
    await opslag.tel(dag, n); return uit(204);
  }

  // ---------- accounts: inloggen met een code per mail; Amazon Cognito maakt, verstuurt en controleert de codes ----------
  let sleutels = new Map();
  async function claims(token) {
    const [k, p, h] = String(token ?? '').split('.'); if (!h) return null;
    const kop = JSON.parse(Buffer.from(k, 'base64url')); if (kop.alg !== 'RS256') return null;
    if (!sleutels.has(kop.kid)) { const r = await haal(`${env.ISSUER}/.well-known/jwks.json`); if (!r.ok) return null; sleutels = new Map((await r.json()).keys.map(x => [x.kid, x])); }
    const jwk = sleutels.get(kop.kid); if (!jwk || !verify('RSA-SHA256', Buffer.from(`${k}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(h, 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(p, 'base64url'));
    return c.iss === env.ISSUER && c.aud === env.CLIENT_ID && c.token_use === 'id' && c.exp * 1000 > +nu() && String(c.email_verified) === 'true' && c.sub ? c : null;
  }
  const cognito = async (actie, b) => {
    const r = await haal(new URL(env.ISSUER).origin + '/', { method: 'POST', headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${actie}` }, body: JSON.stringify({ ClientId: env.CLIENT_ID, ...b }) });
    const d = await r.json().catch(() => ({})); return r.ok ? d : { fout: /^[A-Za-z]{3,60}$/.exec(String(d.__type).split('#').at(-1))?.[0] ?? 'onbekend' };
  };
  const hash = mail => createHmac('sha256', env.CLIENT_SECRET).update(mail + env.CLIENT_ID).digest('base64');
  const log = (wat, waarom) => env.STIL || console.log(`${wat}: ${waarom}`);
  const invoer = e => { const t = e.isBase64Encoded ? Buffer.from(e.body ?? '', 'base64').toString() : e.body ?? ''; if (t.length > 2000) return {}; try { return JSON.parse(t) ?? {}; } catch { return {}; } };
  // Rem per adres van de bezoeker en per mailadres; beide staan alleen als onleesbare code in de database en verdwijnen na twee dagen.
  const teveel = async (soort, wie, max) => await opslag.aantal(dagVan(nu()), `${soort}#${teken(`${soort}|${wie}`).slice(0, 22)}`) > max;

  // Stap 1: code aanvragen. Bestaat het account nog niet, dan wordt het hier gemaakt; het geldt pas na de juiste code.
  // Het antwoord is altijd hetzelfde, dus het verraadt niet of een account al bestond.
  async function code(e, h, c) {
    const mail = String(invoer(e).mail ?? '').trim().toLowerCase();
    if (mail.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return uit(400, { fout: 'Vul een geldig mailadres in.' });
    if (await teveel('code-ip', ipVan(e, h), 15) || await teveel('code-mail', mail, 15) || await teveel('code-alles', 'site', 500)) return uit(429, { fout: 'Te veel aanvragen. Probeer het later opnieuw.' });
    const n = await cognito('SignUp', { Username: mail, SecretHash: hash(mail), UserAttributes: [{ Name: 'email', Value: mail }] });
    if (n.fout && n.fout !== 'UsernameExistsException') log('account niet gemaakt', n.fout);
    const r = await cognito('InitiateAuth', { AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: mail, PREFERRED_CHALLENGE: 'EMAIL_OTP', SECRET_HASH: hash(mail) } });
    if (r.ChallengeName !== 'EMAIL_OTP' || !r.Session) log('code niet verstuurd', r.fout ?? r.ChallengeName ?? 'geen sessie');
    const oud = open('code', c['__Host-toa-code']); // vraagt iemand te snel een nieuwe code, dan blijft de vorige gelden
    return uit(200, { ok: true }, { cookies: [koek('toa-code', verpak('code', { mail, sessie: r.Session || (oud?.mail === mail ? oud.sessie : '') }, 180), 180)] });
  }
  // Stap 2: code controleren. De rol komt uit de groep in de accountdienst; daar kan een gebruiker zelf niets aan wijzigen.
  async function inloggen(e, h, c) {
    const l = open('code', c['__Host-toa-code']), getal = String(invoer(e).code ?? '').replace(/\s/g, '');
    if (!l) return uit(410, { fout: 'De code is verlopen. Vraag een nieuwe aan.' });
    if (!/^\d{6,8}$/.test(getal)) return uit(400, { fout: 'Vul alle cijfers van de code in.' });
    if (await teveel('poging-ip', ipVan(e, h), 30) || await teveel('poging-mail', l.mail, 60)) return uit(429, { fout: 'Te veel pogingen. Probeer het later opnieuw.' });
    const r = l.sessie ? await cognito('RespondToAuthChallenge', { ChallengeName: 'EMAIL_OTP', Session: l.sessie, ChallengeResponses: { USERNAME: l.mail, EMAIL_OTP_CODE: getal, SECRET_HASH: hash(l.mail) } }) : { fout: 'geen sessie' };
    const wie = await claims(r.AuthenticationResult?.IdToken);
    if (!wie) { log('login mislukt', r.fout ?? 'inlogbewijs ongeldig'); return uit(401, { fout: 'Deze code klopt niet of is verlopen.' }); }
    // Tokens worden niet bewaard; de eigen sessie is genoeg.
    return uit(200, { ok: true }, { cookies: [koek('toa-code', '', 0), koek('toa', verpak('sessie', { wie: wie.sub, sinds: +nu(), beheer: [].concat(wie['cognito:groups'] ?? []).includes('beheer') }, SESSIE), SESSIE)] });
  }
  const account = c => open('sessie', c['__Host-toa']);

  async function instellingen(e, c) {
    const s = account(c); if (!s) return uit(401, { fout: 'Log eerst in.' });
    if (e.requestContext.http.method === 'GET') { const r = await opslag.leesAccount(s.wie); if (r?.weg) return uit(401, { fout: 'Dit account bestaat niet meer.' }); return uit(200, { instellingen: r ? schoon(JSON.parse(r.i)) : null, op: r?.op ?? 0 }); }
    if (await teveel('bewaar', s.wie, 500)) return uit(429, { fout: 'Te vaak bewaard. Probeer het later opnieuw.' });
    if ((await opslag.leesAccount(s.wie))?.weg) return uit(401, { fout: 'Dit account bestaat niet meer.' });
    const i = schoon(invoer(e).instellingen); if (!Object.keys(i).length) return uit(400, { fout: 'Geen geldige instellingen.' });
    const op = +nu(); await opslag.bewaarAccount(s.wie, JSON.stringify(i), op); return uit(200, { op });
  }
  // Verwijdert het account met alles wat erin staat. Er blijft alleen een kenmerk zonder naam over tot oude sessies zijn verlopen.
  async function verwijder(c) {
    const s = account(c); if (!s) return uit(401, { fout: 'Log eerst in.' });
    if (s.beheer === true) return uit(403, { fout: 'Een beheerdersaccount verwijder je in AWS.' });
    await opslag.wisAccount(s.wie, Math.floor(+nu() / 1000) + SESSIE); await verwijderLogin(s.wie);
    return uit(200, { ok: true }, { cookies: [koek('toa', '', 0), koek('toa-code', '', 0)] });
  }
  async function cijfers(q, c) {
    const s = account(c); if (!s) return uit(401, { fout: 'Log eerst in.' }); if (s.beheer !== true) return uit(403, { fout: 'Dit account heeft geen toegang.' }); if (!(+nu() - s.sinds < BEHEER)) return uit(401, { fout: 'Log opnieuw in.' });
    const dagen = { 1: 1, 7: 7, 30: 30, 364: 364 }[q.dagen] ?? 30, t = nu(), rij = [];
    const midden = new Date(`${dagVan(t)}T12:00:00Z`);
    for (let i = dagen * 2 - 1; i >= 0; i--) rij.push(dagVan(new Date(midden - i * DAG)));
    const bekend = new Map((await opslag.lees(rij[0], rij.at(-1))).map(x => [x.dag, x.n]));
    const som = ds => ds.reduce((a, d) => { for (const [k, w] of Object.entries(bekend.get(d) ?? {})) a[k] = (a[k] ?? 0) + w; return a; }, {});
    const deze = rij.slice(dagen);
    return uit(200, { dagen, uur: +uurVan(t), totaal: som(deze), vorige: som(rij.slice(0, dagen)), reeks: deze.map(dag => { const n = bekend.get(dag) ?? {}; return { dag, bezoekers: n.bezoekers ?? 0, weergaven: n.weergaven ?? 0, vergelijkingen: n.vergelijkingen ?? 0 }; }) });
  }

  return async e => {
    const h = Object.fromEntries(Object.entries(e.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])), q = e.queryStringParameters ?? {};
    const c = Object.fromEntries((e.cookies ?? h.cookie?.split(';') ?? []).map(x => { const i = x.indexOf('='); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }));
    const weg = `${e.requestContext?.http?.method} ${(e.rawPath ?? '/').replace(/\/$/, '')}`;
    try {
      if (weg === 'POST /api/tel') return await tel(e, h);
      if (['POST /api/code', 'POST /api/inlog', 'POST /api/uit', 'POST /api/instellingen', 'POST /api/verwijder'].includes(weg) && h.origin !== site.origin) return uit(403, { fout: 'Niet toegestaan.' });
      if (weg === 'POST /api/code') return await code(e, h, c);
      if (weg === 'POST /api/inlog') return await inloggen(e, h, c);
      if (weg === 'GET /api/instellingen' || weg === 'POST /api/instellingen') return await instellingen(e, c);
      if (weg === 'POST /api/verwijder') return await verwijder(c);
      if (weg === 'GET /api/cijfers') return await cijfers(q, c);
      if (weg === 'POST /api/uit') return uit(200, { ok: true }, { cookies: [koek('toa', '', 0), koek('toa-code', '', 0)] });
      return uit(404, { fout: 'Bestaat niet.' });
    } catch (fout) { console.error(fout?.name ?? 'fout', weg); return uit(500, { fout: 'Er ging iets mis.' }); }
  };
}

// Opslag in het geheugen, voor de tests en de lokale proef.
export function geheugen() {
  const n = new Map(), gezien = new Set(), aantal = new Map(), zout = new Map(), accounts = new Map();
  return {
    leesAccount: async w => accounts.get(w) ?? null,
    bewaarAccount: async (w, i, op) => { accounts.set(w, { i, op }); },
    wisAccount: async w => { accounts.set(w, { weg: true }); },
    zout: async d => zout.get(d) ?? (zout.set(d, b64(randomBytes(24))), zout.get(d)),
    aantal: async (d, w) => { const k = d + w; aantal.set(k, (aantal.get(k) ?? 0) + 1); return aantal.get(k); },
    eerste: async (d, w, s) => { const k = d + w + s; if (gezien.has(k)) return false; gezien.add(k); return true; },
    tel: async (d, x) => { const o = n.get(d) ?? {}; for (const k in x) o[k] = (o[k] ?? 0) + x[k]; n.set(d, o); },
    lees: async (a, b) => [...n].filter(([d]) => d >= a && d <= b).map(([dag, x]) => ({ dag, n: x })),
  };
}
