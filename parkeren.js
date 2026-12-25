// Parkeertarief op straat uit de open data van de RDW (Nationaal Parkeer Register).
// Alleen de gemeentecode en zonecodes gaan naar de RDW; de exacte bestemming blijft bij PDOK.
const RDW = 'https://opendata.rdw.nl/resource/';
const BEREIK = 350;        // meter: verder weg telt een betaalde zone niet mee
const UITWIJK = 700;       // meter: zover mag een zone liggen als je dichterbij te kort mag staan
const MAX_UURTARIEF = 15;  // hoger is een ontmoedigingstarief of een fout in de data
const DAGEN = ['ZONDAG', 'MAANDAG', 'DINSDAG', 'WOENSDAG', 'DONDERDAG', 'VRIJDAG', 'ZATERDAG'];

const stempel = s => String(s ?? '').replace(/\D/g, '').slice(0, 14).padEnd(14, '0');
export const dagcode = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
export const geldig = (dag, van, tot) => stempel(van) <= dag + '120000' && (!tot || stempel(tot) > dag + '120000');
const minuut = hhmm => Math.floor(hhmm / 100) * 60 + hhmm % 100;

// ---------- afstand tot een gebied ----------
const ringen = wkt => [...wkt.matchAll(/\(([^()]+)\)/g)].map(m => m[1].split(',').map(p => p.trim().split(/\s+/).map(Number)));
export function afstand({ lat, lon }, wkt) { // in meters, 0 binnen het gebied
  const kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 111320, vlak = wkt.includes('POLYGON');
  let binnen = false, best = Infinity;
  for (const ring of ringen(wkt)) {
    const p = ring.map(([x, y]) => [(x - lon) * kx, (y - lat) * ky]);
    p.forEach(([ax, ay], i) => {
      const [bx, by] = p[(i + 1) % p.length], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
      if (vlak && (ay > 0) !== (by > 0) && 0 < dx * -ay / dy + ax) binnen = !binnen;
      const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    });
  }
  return binnen ? 0 : best;
}

// ---------- ophalen ----------
const tekst = s => `'${String(s).replace(/'/g, "''")}'`, lijst = a => [...new Set(a)].map(tekst).join(',');
export async function haalZones(plek, haal, nu = new Date()) {
  const rdw = (id, waar, velden) => haal(`${RDW}${id}.json?${new URLSearchParams({ $where: waar, $limit: 20000, ...(velden && { $select: velden }) })}`, 12000);
  const g = await haal(`https://api.pdok.nl/bzk/locatieserver/search/v3_1/reverse?type=gemeente&rows=1&fl=gemeentecode&lat=${plek.lat}&lon=${plek.lon}`, 8000);
  const code = g.response?.docs?.[0]?.gemeentecode; if (!code) return [];
  const gem = `areamanagerid='${+code}'`, vandaag = dagcode(nu), loopt = (van, tot) => r => !r[tot] || stempel(r[tot]) > vandaag + '000000';
  const [regelingen, speciaal] = await Promise.all([
    rdw('qtex-qwd8', `${gem} AND usageid='BETAALDP'`), rdw('hpi4-mynq', `${gem} AND datespecialday>='${vandaag}'`).catch(() => []) ]);
  const actief = regelingen.filter(loopt('', 'enddatearearegulation')); if (!actief.length) return [];
  const vormen = await rdw('nsk3-v9n7', `${gem} AND areaid in(${lijst(actief.map(r => r.areaid))})`);
  const dichtbij = new Map();
  for (const v of vormen.filter(loopt('', 'enddatearea'))) {
    if (!v.areageometryastext) continue;
    const m = afstand(plek, v.areageometryastext); if (m > UITWIJK) continue;
    if (!(dichtbij.get(v.areaid)?.meter <= m)) dichtbij.set(v.areaid, { id: v.areaid, meter: Math.round(m), van: v.startdatearea, tot: v.enddatearea });
  }
  if (![...dichtbij.values()].some(z => z.meter <= BEREIK)) return [];
  const zones = [...dichtbij.values()].sort((a, b) => a.meter - b.meter).slice(0, 20), ids = new Set(zones.map(z => z.id));
  const mijn = actief.filter(r => ids.has(r.areaid));
  const [vakken, namen] = await Promise.all([
    rdw('ixf8-gtwq', `${gem} AND regulationid in(${lijst(mijn.map(r => r.regulationid))})`), rdw('adw6-9hsg', `${gem} AND areaid in(${lijst(ids)})`) ]);
  const lopend = vakken.filter(loopt('', 'enddatetimeframe')).filter(v => v.farecalculationcode);
  if (!lopend.length) return [];
  const delen = (await rdw('534e-5vdg', `${gem} AND farecalculationcode in(${lijst(lopend.map(v => v.farecalculationcode))})`)).filter(loopt('', 'enddatefarepart'));
  const tarieven = {};
  for (const d of delen) (tarieven[d.farecalculationcode] ??= []).push({ van: d.startdatefarepart, tot: d.enddatefarepart, vanaf: +d.startdurationfarepart, tm: +d.enddurationfarepart, bedrag: +d.amountfarepart, stap: +d.stepsizefarepart || 1 });
  const dagen = {}; for (const s of speciaal) (dagen[String(s.datespecialday).slice(0, 8)] ??= []).push(s.namespecialday);
  return zones.map(z => ({
    ...z, naam: (namen.find(n => n.areaid === z.id)?.areadesc ?? z.id).replace(/\s*\([^)]*\)/g, '').replace(/\s+ma-z[ao]\b.*$/, '').replace(/_/g, ' ').trim(), tarieven, dagen,
    regels: mijn.filter(r => r.areaid === z.id).map(r => ({
      van: r.startdatearearegulation, tot: r.enddatearearegulation,
      vakken: lopend.filter(v => v.regulationid === r.regulationid).map(v => ({ dag: v.daytimeframe, begin: minuut(+v.starttimetimeframe), eind: minuut(+v.endtimetimeframe), code: v.farecalculationcode, max: +v.maxdurationright || 0, van: v.startdatetimeframe, tot: v.enddatetimeframe })),
    })),
  }));
}

// ---------- rekenen ----------
const delenOp = (zone, code, dag) => (zone.tarieven[code] ?? []).filter(d => geldig(dag, d.van, d.tot)).sort((a, b) => a.vanaf - b.vanaf);
const kostenVoor = (delen, min) => delen.reduce((s, d) => s + Math.ceil(Math.max(0, Math.min(min, d.tm) - d.vanaf) / d.stap - 1e-9) * d.bedrag, 0);
const perUur = delen => delen.length && delen.every(d => d.stap <= 120) ? Math.max(...delen.map(d => d.tm - d.vanaf > 1 ? d.bedrag * 60 / d.stap : 0)) : null;

// Alle vakken van een regeling op één kalenderdag; een feestdag van de gemeente gaat voor de weekdag.
function vakkenOp(zone, d) {
  const dag = dagcode(d), alle = zone.regels.filter(r => geldig(dag, r.van, r.tot)).map(r => r.vakken.filter(v => geldig(dag, v.van, v.tot)));
  const naam = (zone.dagen[dag] ?? []).find(n => alle.some(r => r.some(v => v.dag === n))) ?? DAGEN[d.getDay()];
  const vandaag = alle.map(r => r.filter(v => v.dag === naam && delenOp(zone, v.code, dag).length));
  const betaald = r => r.some(v => delenOp(zone, v.code, dag).some(x => x.bedrag > 0));
  return vandaag.map(r => betaald(r) ? r : []);
}
// Het gewone uurtarief van een zone: van vandaag, of van een andere dag in die week als parkeren nu gratis is.
function uurtarief(zone, start) {
  for (let i = 0; i < 7; i++) {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const t = vakkenOp(zone, d).flat().map(v => perUur(delenOp(zone, v.code, dagcode(d)))).filter(x => x > 0);
    if (t.length) return Math.min(...t);
  }
  return null;
}
// Kosten van aankomst tot vertrek. Betaald is elke minuut waarop een uurtarief geldt. Per parkeerdag
// (5 uur 's ochtends tot 5 uur) telt het goedkoopste: alles per uur, of een dagkaart plus de uren erbuiten.
export function parkeerTarief(zone, aankomst, vertrek) {
  const dagen = new Map(), cache = new Map(), plus = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  const eind = Math.min(+vertrek, +aankomst + 14 * 864e5); let maxDuur = 0;
  for (let t = +aankomst; t < eind; t += 60000) {
    const d = new Date(t), dag = dagcode(d), m = d.getHours() * 60 + d.getMinutes();
    if (!cache.has(dag)) cache.set(dag, vakkenOp(zone, d).flat().map(v => ({ ...v, uur: perUur(delenOp(zone, v.code, dag)) })).sort((a, b) => a.uur - b.uur));
    const nu = cache.get(dag).filter(v => m >= v.begin && m < v.eind), uur = nu.find(v => v.uur != null);
    if (!uur) continue;
    const sleutel = dagcode(new Date(t - 5 * 3600e3));
    if (!dagen.has(sleutel)) dagen.set(sleutel, { dag, min: 0, los: {}, kaarten: {} });
    const p = dagen.get(sleutel); p.min++; plus(p.los, uur.code); p.laatste = t + 60000;
    if (uur.max) p.max = Math.max(p.max ?? 0, uur.max);
    for (const code of new Set(nu.filter(v => v.uur == null).map(v => v.code))) { const k = p.kaarten[code] ??= { min: 0, los: {} }; k.min++; plus(k.los, uur.code); }
  }
  let kosten = 0, minuten = 0, dagkaart = false, tot = null;
  for (const p of dagen.values()) {
    const prijs = (code, min) => kostenVoor(delenOp(zone, code, p.dag), min);
    const perUurTotaal = Object.entries(p.los).reduce((s, [c, n]) => s + prijs(c, n), 0);
    const kaarten = Object.entries(p.kaarten).map(([c, k]) => prijs(c, k.min) + Object.entries(p.los).reduce((s, [u, n]) => s + prijs(u, n - (k.los[u] ?? 0)), 0));
    const beste = Math.min(perUurTotaal, ...kaarten);
    kosten += beste; minuten += p.min; tot = p.laatste;
    if (beste < perUurTotaal) dagkaart = true; else if (p.max && p.min > p.max) maxDuur = Math.max(maxDuur, p.max);
  }
  const basis = uurtarief(zone, aankomst);
  kosten = Math.round(kosten * 100) / 100;
  return { kosten, uren: minuten / 60, dagkaart, maxDuur, uurprijs: dagkaart || !minuten ? basis : kosten / (minuten / 60), basis, tot: tot && new Date(tot) };
}
// Dichtstbijzijnde bruikbare zone: met een normaal uurtarief en, als het kan, zonder te korte maximale duur.
export function kiesZone(zones, aankomst, vertrek) {
  const dag = dagcode(aankomst);
  const goed = zones.filter(z => geldig(dag, z.van, z.tot)).filter(z => { const u = uurtarief(z, aankomst); return u && u <= MAX_UURTARIEF; });
  if (!goed.length || goed[0].meter > BEREIK) return null;
  const vrij = goed.find(z => !parkeerTarief(z, aankomst, vertrek).maxDuur) ?? goed[0];
  return vrij === goed[0] ? vrij : { ...vrij, uitwijk: true };
}

// ---------- garages ----------
export const LOOPBEREIK = 650; // meter hemelsbreed, ongeveer 10 minuten lopen
export const loopMin = meter => Math.round(meter * 1.3 / 80);
export const meters = (a, b) => Math.hypot((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180) * 111320, (a.lat - b.lat) * 111320);
export function garagesBij(plek, garages) {
  return garages.map(([naam, lat, lon, tarief]) => ({ naam, lat, lon, tarief, meter: Math.round(meters(plek, { lat, lon })) }))
    .filter(g => g.meter <= LOOPBEREIK).sort((a, b) => a.meter - b.meter);
}
// Per etmaal na inrijden: de prijs per tijdstap tot het dagmaximum. Een avond met een eigen maximum of een
// nacht met een eigen stap wordt apart geteld.
export function garageTarief(garage, aankomst, vertrek) {
  const [delen0, dagMax, extra = {}] = garage.tarief, delen = delen0.map(([vanaf, tm, bedrag, stap]) => ({ vanaf, tm, bedrag, stap }));
  const venster = extra.avond ?? extra.nacht, [van, tot] = venster ?? [], in_ = d => { const u = d.getHours() + d.getMinutes() / 60; return venster && (u >= van || u < tot); };
  const minuten = Math.max(0, Math.round((vertrek - aankomst) / 60000)); let kosten = 0, dagkaart = false;
  for (let begin = 0; begin < minuten; begin += 1440) {
    let dag = 0, avond = 0;
    if (!venster) dag = Math.min(1440, minuten - begin);
    else for (let m = begin; m < Math.min(begin + 1440, minuten); m++) in_(new Date(+aankomst + m * 60000)) ? avond++ : dag++;
    const nacht = extra.nacht ? Math.ceil(avond / extra.nacht[2]) * extra.nacht[3] : extra.avond ? Math.min(kostenVoor(delen, avond), extra.avond[2]) : 0;
    const los = kostenVoor(delen, dag) + nacht, prijs = dagMax ? Math.min(los, dagMax) : los;
    if (prijs < los || nacht && extra.avond && nacht === extra.avond[2]) dagkaart = true;
    kosten += prijs;
  }
  const basis = Math.max(...delen.map(d => d.bedrag * 60 / d.stap)), uren = minuten / 60; kosten = Math.round(kosten * 100) / 100;
  return { kosten, uren, dagkaart, maxDuur: 0, uurprijs: dagkaart || !minuten ? basis : kosten / uren, basis };
}
// De voordeligste plek; bij minder dan 2 euro verschil de kortste loop. Straat waar je te kort mag staan komt achteraan.
export function kiesPlek(plekken) {
  const metPrijs = plekken.filter(p => p.kosten != null), ruim = metPrijs.filter(p => !p.maxDuur), lijst = ruim.length ? ruim : metPrijs;
  if (!lijst.length) return null;
  const laagst = Math.min(...lijst.map(p => p.kosten));
  return lijst.filter(p => p.kosten - laagst < 2).reduce((a, b) => b.meter < a.meter ? b : a);
}
