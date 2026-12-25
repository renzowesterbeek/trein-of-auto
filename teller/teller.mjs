// Telt bezoek zonder cookies en zonder ritten. Regelt ook het inloggen; de cijfers zijn alleen voor accounts met de rol beheer.
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';

const DAG = 864e5, SESSIE = 12 * 3600;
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

export function maak({ opslag, env, haal = fetch, nu = () => new Date() }) {
  const site = new URL(env.SITE), eigen = site.hostname.replace(/^www\./, '');
  const teken = x => createHmac('sha256', env.GEHEIM).update(x).digest('base64url');
  const verpak = (soort, o, sec) => { const p = b64(JSON.stringify({ ...o, soort, tot: +nu() + sec * 1000 })); return `${p}.${teken(p)}`; };
  const open = (soort, s) => {
    const [p, h] = String(s ?? '').split('.'); if (!p || !h) return null;
    const a = Buffer.from(h), b = Buffer.from(teken(p)); if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const o = JSON.parse(Buffer.from(p, 'base64url')); return o.soort === soort && o.tot > +nu() ? o : null;
  };
  const koek = (naam, w, sec) => `__Host-${naam}=${w}; Path=/; Max-Age=${sec}; HttpOnly; Secure; SameSite=Lax`;
  const uit = (statusCode, body, extra = {}) => ({ statusCode, headers: { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...extra.headers }, ...(extra.cookies && { cookies: extra.cookies }), body: body == null ? '' : JSON.stringify(body) });
  const naar = (url, cookies) => ({ statusCode: 302, headers: { location: url, 'cache-control': 'no-store' }, cookies, body: '' });
  const terugUrl = new URL('/api/terug', site).href, beheer = q => new URL(`/beheer/${q ?? ''}`, site).href;

  async function tel(e, h) {
    const ua = h['user-agent'] ?? '';
    if (h.origin !== site.origin || !ua || BOT.test(ua)) return uit(204);
    const tekst = e.isBase64Encoded ? Buffer.from(e.body ?? '', 'base64').toString() : e.body ?? ''; if (tekst.length > 500) return uit(204);
    let x; try { x = JSON.parse(tekst); } catch { return uit(204); }
    const t = nu(), dag = dagVan(t), ip = h['cloudfront-viewer-address']?.replace(/:\d+$/, '') ?? e.requestContext?.http?.sourceIp ?? ''; // x-forwarded-for kan een bezoeker zelf invullen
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

  // ---------- accounts: OpenID Connect met PKCE; de accountdienst bewaart wachtwoorden, codes en passkeys ----------
  let sleutels = new Map();
  async function claims(token, nonce) {
    const [k, p, h] = String(token ?? '').split('.'); if (!h) return null;
    const kop = JSON.parse(Buffer.from(k, 'base64url')); if (kop.alg !== 'RS256') return null;
    if (!sleutels.has(kop.kid)) { const r = await haal(`${env.ISSUER}/.well-known/jwks.json`); if (!r.ok) return null; sleutels = new Map((await r.json()).keys.map(x => [x.kid, x])); }
    const jwk = sleutels.get(kop.kid); if (!jwk || !verify('RSA-SHA256', Buffer.from(`${k}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(h, 'base64url'))) return null;
    const c = JSON.parse(Buffer.from(p, 'base64url'));
    return c.iss === env.ISSUER && c.aud === env.CLIENT_ID && c.token_use === 'id' && c.nonce === nonce && c.exp * 1000 > +nu() && String(c.email_verified) === 'true' && c.sub ? c : null;
  }
  async function login() {
    const v = b64(randomBytes(32)), state = b64(randomBytes(16)), nonce = b64(randomBytes(16)), u = new URL(`${env.INLOG}/oauth2/authorize`);
    for (const [k, w] of Object.entries({ response_type: 'code', client_id: env.CLIENT_ID, redirect_uri: terugUrl, scope: 'openid email', state, nonce, code_challenge: createHash('sha256').update(v).digest('base64url'), code_challenge_method: 'S256' })) u.searchParams.set(k, w);
    return naar(u.href, [koek('toa-login', verpak('login', { v, state, nonce }, 600), 600)]);
  }
  const fout = waarom => env.STIL || console.log(`login mislukt: ${waarom}`);
  async function terug(q, c) {
    const l = open('login', c['__Host-toa-login']), weg = koek('toa-login', '', 0);
    if (!l || !q.code || q.state !== l.state) return fout(!l ? 'geen inlogkoekje' : q.error ? 'afgebroken' : 'state klopt niet'), naar(beheer('?fout=login'), [weg]);
    const r = await haal(`${env.INLOG}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${env.CLIENT_ID}:${env.CLIENT_SECRET}`).toString('base64')}` }, body: new URLSearchParams({ grant_type: 'authorization_code', code: q.code, code_verifier: l.v, redirect_uri: terugUrl, client_id: env.CLIENT_ID }).toString() });
    const wie = r.ok && await claims((await r.json()).id_token, l.nonce); if (!wie) return fout(r.ok ? 'inlogbewijs ongeldig' : `code geweigerd, ${/^[a-z_]{3,40}$/.exec((await r.json().catch(() => ({}))).error)?.[0] ?? r.status}`), naar(beheer('?fout=login'), [weg]);
    // De rol komt uit de groep in de accountdienst; daar kan een gebruiker zelf niets aan wijzigen.
    return naar(beheer(), [weg, koek('toa', verpak('sessie', { wie: wie.sub, beheer: [].concat(wie['cognito:groups'] ?? []).includes('beheer') }, SESSIE), SESSIE)]);
  }
  const account = c => open('sessie', c['__Host-toa']);
  const uitUrl = () => { const u = new URL(`${env.INLOG}/logout`); u.searchParams.set('client_id', env.CLIENT_ID); u.searchParams.set('logout_uri', beheer()); return u.href; };

  async function cijfers(q, c) {
    const s = account(c); if (!s) return uit(401, { fout: 'Log eerst in.' }); if (s.beheer !== true) return uit(403, { fout: 'Dit account heeft geen toegang.' });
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
      if (weg === 'GET /api/login') return await login();
      if (weg === 'GET /api/terug') return await terug(q, c);
      if (weg === 'GET /api/cijfers') return await cijfers(q, c);
      if (weg === 'POST /api/uit') return h.origin === site.origin ? uit(200, { naar: uitUrl() }, { cookies: [koek('toa', '', 0)] }) : uit(403, { fout: 'Niet toegestaan.' });
      return uit(404, { fout: 'Bestaat niet.' });
    } catch (fout) { console.error(fout?.name ?? 'fout', weg); return uit(500, { fout: 'Er ging iets mis.' }); }
  };
}

// Opslag in het geheugen, voor de tests en de lokale proef.
export function geheugen() {
  const n = new Map(), gezien = new Set(), aantal = new Map(), zout = new Map();
  return {
    zout: async d => zout.get(d) ?? (zout.set(d, b64(randomBytes(24))), zout.get(d)),
    aantal: async (d, w) => { const k = d + w; aantal.set(k, (aantal.get(k) ?? 0) + 1); return aantal.get(k); },
    eerste: async (d, w, s) => { const k = d + w + s; if (gezien.has(k)) return false; gezien.add(k); return true; },
    tel: async (d, x) => { const o = n.get(d) ?? {}; for (const k in x) o[k] = (o[k] ?? 0) + x[k]; n.set(d, o); },
    lees: async (a, b) => [...n].filter(([d]) => d >= a && d <= b).map(([dag, x]) => ({ dag, n: x })),
  };
}
