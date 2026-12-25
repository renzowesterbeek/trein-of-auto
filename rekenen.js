// Rekenmodel van Trein of auto. Geen DOM, geen netwerk: te testen met `node --test`.
// Bronnen en peildata staan in README.md.

// Officiële NS-prijslijst consumenten, geldig tot 1 juni 2027: enkele reis 2e klas vol tarief
// voor 8 (en minder) tot en met 200 tariefeenheden, in stappen van één.
const NS_TABEL = [3,3.3,3.5,3.7,4,4.2,4.4,4.6,4.9,5.1,5.3,5.5,5.8,6,6.2,6.4,6.6,6.9,7.1,7.3,
  7.5,7.8,8,8.2,8.4,8.7,8.9,9.1,9.3,9.6,9.8,10,10.2,10.5,10.7,10.9,11.1,11.3,11.6,11.8,
  12,12.2,12.4,12.7,12.9,13.1,13.3,13.6,13.8,14,14.2,14.4,14.7,14.9,15.1,15.3,15.7,15.9,16.2,16.4,
  16.6,16.8,16.9,17.1,17.3,17.5,17.8,18,18.2,18.4,18.7,18.9,19.1,19.3,19.5,19.7,19.8,20,20.2,20.4,
  20.6,20.8,21,21.1,21.3,21.5,21.6,21.8,22,22.1,22.3,22.5,22.7,22.8,23,23.1,23.3,23.4,23.6,23.8,
  23.9,24.1,24.2,24.4,24.5,24.7,24.8,25,25.2,25.3,25.5,25.6,25.8,25.9,26,26.1,26.2,26.3,26.4,26.5,
  26.6,26.7,26.8,26.9,27,27.1,27.2,27.3,27.4,27.5,27.6,27.7,27.8,27.9,28,28.1,28.2,28.3,28.4,28.5,
  28.6,28.7,28.8,28.9,29,29.1,29.2,29.3,29.3,29.4,29.5,29.6,29.7,29.8,29.9,30,30.1,30.2,30.2,30.3,
  30.4,30.5,30.6,30.7,30.8,30.9,31,31,31.1,31.2,31.3,31.4,31.5,31.6,31.7,31.8,31.9,31.9,32,32.1,
  32.2,32.3,32.4,32.5,32.6,32.7,32.8,32.8,32.9,33,33.1,33.2,33.3];
// Op de HSL rekent NS met de afstand over het oude spoor.
const HSL_EENHEDEN = { 'Rotterdam Centraal|Schiphol Airport': 67, 'Breda|Rotterdam Centraal': 50 };
const NS_VERHOGING = { vanaf: new Date(2027, 5, 1), factor: 1.047 };
const HSL_TOESLAG = 3.2;
const BTM = { opstap: 1.21, km: 0.21, perVervoerder: { RET: 0.186, GVB: 0.227 } }; // tarieven 2027

export const CO2 = { uitlaat: 2.139, productie: 0.655, trein: 0.030, btm: 0.057 }; // kg CO2-eq, bron tot wiel, lijst 2026

export const ABONNEMENTEN = {
  geen: 'Geen',
  dalvoordeel: 'Dal Voordeel',
  weekendvrij: 'Weekend Vrij',
  weekendvrijdal: 'Weekend Vrij met dalkorting',
  dalvrij: 'Dal Vrij',
  altijdvrij: 'Altijd Vrij',
};

// Algemene startwaarden; ieders eigen cijfers staan in de browser.
export const STANDAARD = {
  verbruik: 17.5,        // km per liter
  benzine: 2.08,         // euro per liter; alleen als de prijs van het CBS niet te laden is
  slijtage: 0.03,        // euro per km, banden en slijtage
  onderhoud: 900,        // euro per jaar
  onderhoudKm: 50,       // % van het onderhoud dat meeloopt met de kilometers
  afschrijving: 750,     // euro per jaar
  kmJaar: 10000,
  spitsExtra: 20,        // % extra autotijd in de spits
  parkeerMin: 3,         // minuten plek zoeken en betalen, per enkele rit; lopen telt apart
  abonnement: 'geen',    // van jezelf
  abosMee: [],           // van persoon 2, 3, …; leeg = geen
  voor: 'WALK',          // naar het station: WALK of BIKE
  na: 'WALK',            // vanaf het station: WALK, BIKE of OV (OV-fiets)
  fietsMax: 20,          // minuten fietsen per stuk
};

// Nieuwste gemiddelde pompprijs Euro95 uit CBS-tabel 80416ned: { prijs, dag } of null.
export function pompprijs(rijen) {
  const goed = (rijen ?? []).filter(r => /^\d{8}$/.test(r.Perioden) && r.BenzineEuro95_1 > 1 && r.BenzineEuro95_1 < 4).sort((a, b) => a.Perioden.localeCompare(b.Perioden)).at(-1);
  return goed ? { prijs: goed.BenzineEuro95_1, dag: goed.Perioden.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') } : null;
}

// Euro per maand, 2e klas, tarief 2026. Zit niet in de ritprijs; de app meldt het apart.
export const ABO_PRIJS = { dalvoordeel: 6.35, weekendvrij: 39.5, weekendvrijdal: 43.5, dalvrij: 127.95, altijdvrij: 399.95 };

const RAIL = new Set(['HIGHSPEED_RAIL','LONG_DISTANCE','NIGHT_RAIL','REGIONAL_FAST_RAIL','REGIONAL_RAIL','SUBURBAN','RAIL']);
const STADS = new Set(['BUS','COACH','TRAM','SUBWAY']);
export const isTrein = m => RAIL.has(m);
export const isStads = m => STADS.has(m);

export function treinprijs(eenheden, datum) {
  if (eenheden <= 0) return 0;
  const p = NS_TABEL[Math.min(200, Math.max(8, Math.round(eenheden))) - 8];
  return datum >= NS_VERHOGING.vanaf ? Math.round(p * NS_VERHOGING.factor * 10) / 10 : p;
}

const minuut = d => d.getHours() * 60 + d.getMinutes();
// Feestdagen volgens NS: de hele dag daltarief. Geeft de naam of null.
export function feestdag(d) {
  const j = d.getFullYear(), a = j % 19, b = Math.floor(j / 100), c = j % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114, maand = Math.floor(n / 31) - 1, dag = n % 31 + 1; // eerste paasdag
  const rond = k => new Date(j, maand, dag + k).toDateString();
  const vast = {
    '1-1': 'Nieuwjaarsdag', '25-12': 'Eerste kerstdag', '26-12': 'Tweede kerstdag',
    [new Date(j, 3, 27).getDay() === 0 ? '26-4' : '27-4']: 'Koningsdag', ...(j % 5 ? {} : { '5-5': 'Bevrijdingsdag' }),
  };
  const pasen = { [rond(-2)]: 'Goede Vrijdag', [rond(0)]: 'Eerste paasdag', [rond(1)]: 'Tweede paasdag', [rond(39)]: 'Hemelvaartsdag', [rond(49)]: 'Eerste pinksterdag', [rond(50)]: 'Tweede pinksterdag' };
  return vast[`${d.getDate()}-${d.getMonth() + 1}`] ?? pasen[d.toDateString()] ?? null;
}
export function isSpits(d) {
  if (feestdag(d)) return false;
  if (d.getDay() === 0 || d.getDay() === 6) return false;
  const m = minuut(d);
  return (m >= 390 && m < 540) || (m >= 960 && m < 1110); // 6:30-9:00 en 16:00-18:30
}
export function isWeekend(d) { // vrijdag 18:30 tot maandag 4:00, en feestdagen tot 4:00 de volgende ochtend
  if (feestdag(d) || feestdag(new Date(d - 4 * 3600e3))) return true;
  const g = d.getDay(), m = minuut(d);
  return g === 6 || g === 0 || (g === 5 && m >= 1110) || (g === 1 && m < 240);
}

// Deel van het volle tarief dat de abonnementhouder en de meereizigers betalen.
export function kortingsfactor(abo, d) {
  const dal = !isSpits(d), we = isWeekend(d);
  const zelf = {
    geen: 1,
    dalvoordeel: dal ? 0.6 : 1,
    weekendvrij: we ? 0 : 1,
    weekendvrijdal: we ? 0 : dal ? 0.6 : 1,
    dalvrij: dal ? 0 : 1,
    altijdvrij: 0,
  }[abo] ?? 1;
  const samen = abo !== 'geen' && dal; // ook met Weekend Vrij doordeweeks in de daluren
  return { zelf, mee: samen ? 0.6 : 1 };
}

export function decodeer(s, precisie = 6) {
  const uit = [], f = 10 ** precisie;
  let i = 0, la = 0, lo = 0;
  const stap = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r += (b & 31) * 2 ** sh; sh += 5; } while (b >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
  while (i < s.length) { la += stap(); lo += stap(); uit.push([la / f, lo / f]); }
  return uit;
}
export function afstandKm(a, b) {
  const r = Math.PI / 180, x = (b[0] - a[0]) * r, y = (b[1] - a[1]) * r;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(y / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const lijn = leg => {
  const p = leg.legGeometry?.points ? decodeer(leg.legGeometry.points, leg.legGeometry.precision ?? 6) : [];
  return p.length > 1 ? p : [[leg.from.lat, leg.from.lon], [leg.to.lat, leg.to.lon]];
};
const lengte = p => p.reduce((km, x, i) => i ? km + afstandKm(p[i - 1], x) : 0, 0);
export const legKm = leg => lengte(lijn(leg));

// Spoorafstand als benadering van de tariefeenheden, met de vaste waarde voor stukken HSL.
export function tarief(leg) {
  const p = lijn(leg), halten = [leg.from, ...(leg.intermediateStops ?? []), leg.to];
  let eenheden = lengte(p), toeslag = 0;
  const bij = h => p.reduce((b, x, i) => { const d = afstandKm(x, [h.lat, h.lon]); return d < b[0] ? [d, i] : b; }, [Infinity, 0])[1];
  for (let i = 1; i < halten.length; i++) {
    const sleutel = [halten[i - 1].name, halten[i].name].sort().join('|'), vast = HSL_EENHEDEN[sleutel];
    if (!vast) continue;
    const [a, b] = [bij(halten[i - 1]), bij(halten[i])].sort((x, y) => x - y);
    eenheden += vast - lengte(p.slice(a, b + 1));
    if (sleutel === 'Rotterdam Centraal|Schiphol Airport') toeslag += HSL_TOESLAG;
  }
  return { eenheden, toeslag };
}

// Deel van het volle tarief per reiziger, met de reden. Ieder betaalt met het eigen abonnement; wie anders
// het volle tarief betaalt, krijgt samenreiskorting van een ander. Die korting wordt altijd maximaal
// gebruikt: drie meereizigers per abonnement, en twee abonnees geven hem ook aan elkaar.
export function groepskorting(abos, d) {
  const k = abos.map(a => kortingsfactor(a, d)), gevers = k.filter(x => x.mee < 1).length;
  let plek = 3 * gevers;
  return k.map(x => {
    const ander = gevers - (x.mee < 1 ? 1 : 0) > 0;
    if (x.zelf > 0.6 && ander && plek-- > 0) return { factor: 0.6, reden: 'samen' };
    return { factor: x.zelf, reden: x.zelf === 0 ? 'vrij' : x.zelf < 1 ? 'dal' : 'vol' };
  });
}

// Eén ov-reis (een itinerary van Transitous); `abos` bevat per reiziger het abonnement.
export function ovReis(it, abos) {
  const personen = abos.length;
  let treinKm = 0, eenheden = 0, stadsKm = 0, stads = 0, toeslag = 0, checkin = null, inKeten = false, onbekend = false;
  for (const l of it.legs) {
    if (isTrein(l.mode)) {
      treinKm += legKm(l); checkin ??= new Date(l.startTime); inKeten = false;
      const t = tarief(l); eenheden += t.eenheden; toeslag += t.toeslag;
    } else if (isStads(l.mode)) {
      const km = legKm(l);
      stadsKm += km;
      stads += (inKeten ? 0 : BTM.opstap) + km * (BTM.perVervoerder[l.agencyName] ?? BTM.km);
      inKeten = true; // overstap binnen 35 minuten: één opstaptarief
    } else if (l.mode === 'FERRY' && l.agencyName !== 'GVB') onbekend = true;
  }
  const vol = checkin ? treinprijs(eenheden, checkin) : 0;
  const groep = checkin ? groepskorting(abos, checkin) : [], per = abos.map((_, i) => vol * (groep[i]?.factor ?? 0));
  const trein = per.reduce((a, b) => a + b, 0), kaartjes = Object.fromEntries(per.map((p, i) => ['kaartje' + i, p]));
  const min = f => it.legs.reduce((s, l) => s + (f(l.mode) ? l.duration / 60 : 0), 0);
  const tijd = { minTrein: min(isTrein), minStads: min(isStads), minFiets: min(m => m === 'BIKE'), minLoop: min(m => m === 'WALK') };
  const minWacht = Math.max(0, it.duration / 60 - Object.values(tijd).reduce((a, b) => a + b, 0));
  return {
    trein, ...kaartjes, redenen: groep.map(x => x.reden), ...tijd, minWacht, stads: stads * personen, toeslag: toeslag * personen, vol,
    kosten: trein + (stads + toeslag) * personen,
    minuten: it.duration / 60, treinKm, stadsKm, onbekend,
    spits: checkin ? isSpits(checkin) : false,
    co2Trein: treinKm * CO2.trein * personen, co2Stads: stadsKm * CO2.btm * personen,
    co2: (treinKm * CO2.trein + stadsKm * CO2.btm) * personen,
  };
}

// Eén enkele autorit, voor wie de auto al bezit: alleen kosten die met de kilometers meelopen.
export function autoRit(km, minuten, vertrek, s) {
  const liters = km / s.verbruik, perJaar = bedrag => km * bedrag / s.kmJaar;
  const brandstof = liters * s.benzine, slijtage = km * s.slijtage, onderhoud = perJaar(s.onderhoud * s.onderhoudKm / 100);
  const afschrijving = perJaar(s.afschrijving);
  const minSpits = isSpits(vertrek) ? minuten * s.spitsExtra / 100 : 0;
  return {
    km, brandstof, slijtage, onderhoud, afschrijving, kosten: brandstof + slijtage + onderhoud + afschrijving,
    minRijden: minuten, minSpits, minParkeren: s.parkeerMin, minuten: minuten + minSpits + s.parkeerMin,
    co2Uitlaat: liters * CO2.uitlaat, co2Productie: liters * CO2.productie, co2: liters * (CO2.uitlaat + CO2.productie),
  };
}

// Een fiets staat bij een station van trein of metro. Bij een losse bus- of tramhalte telt hij niet mee; lopen op het station mag ertussen.
export const vanStation = m => isTrein(m) || m === 'SUBWAY';
export function fietsBijTrein(it) {
  const l = it.legs.filter(x => x.mode !== 'WALK');
  return l.every((x, i) => x.mode !== 'BIKE' || vanStation((i ? l[i - 1] : l[i + 1])?.mode));
}
export const fietsVoor = it => it.legs[0]?.mode === 'BIKE' ? it.legs[0] : null;
export const fietsNa = it => it.legs.length > 1 && it.legs.at(-1).mode === 'BIKE' ? it.legs.at(-1) : null;
// Kun je op het station waar de fietsrit begint een OV-fiets huren? `punten` is de lijst [lat, lon] met uitgiftepunten.
export const kanOvFiets = (it, punten) => { const f = fietsNa(it); return !f || punten.some(p => afstandKm(p, [f.from.lat, f.from.lon]) < .6); };
// Vanaf het station: ov (of lopen) of de OV-fiets. Een minuut reistijd telt per persoon voor 15 cent.
export const kiesNaStation = (ov, ovfiets, personen = 1) => ovfiets.kosten - ov.kosten < (ov.minuten - ovfiets.minuten) * .15 * personen ? 'ovfiets' : 'ov';

// Kies de reis met de beste mix van aankomst en gemak; elke overstap telt als 5 minuten.
// Een eigen fiets krijgt 5 minuten voorrang, een OV-fiets moet minstens 5 minuten opleveren (`na` = 'OV').
export function besteReis(its, vertrek, na = 'WALK') {
  const score = i => (new Date(i.endTime) - vertrek) / 60000 + 5 * i.transfers + 0.5 * i.duration / 60
    - (fietsVoor(i) ? 5 : 0) + (fietsNa(i) ? (na === 'OV' ? 5 : -5) : 0);
  return its.filter(i => new Date(i.startTime) - vertrek < 3 * 3600e3 && i.legs.some(l => isTrein(l.mode) || isStads(l.mode)) && fietsBijTrein(i))
    .sort((a, b) => score(a) - score(b))[0] ?? null;
}

// Zet de fietsstukken van de heenreis omgekeerd aan de terugreis vast: de fiets staat bij hetzelfde station.
export function metFietsTerug(it, heen) {
  const na = fietsNa(heen), voor = fietsVoor(heen), legs = [...it.legs];
  let start = new Date(it.startTime), eind = new Date(it.endTime);
  const stuk = (l, van) => ({ ...l, from: l.to, to: l.from, startTime: van.toISOString(), endTime: new Date(+van + l.duration * 1000).toISOString() });
  if (na) { start = new Date(start - na.duration * 1000); legs.unshift(stuk(na, start)); }
  if (voor) { const l = stuk(voor, eind), w = legs.at(-1); if (w.to.name === 'END') legs[legs.length - 1] = { ...w, to: { ...w.to, name: voor.to.name } }; legs.push({ ...l, to: { ...l.to, name: 'END' } }); eind = new Date(l.endTime); }
  return { ...it, legs, startTime: start.toISOString(), endTime: eind.toISOString(), duration: (eind - start) / 1000 };
}

// OV-fiets: per fiets per 24 uur.
export function ovFietsKosten(van, tot, personen) {
  const prijs = van < new Date(2027, 0, 1) ? 4.8 : 4.95;
  return prijs * personen * Math.max(1, Math.ceil((tot - van) / 864e5));
}

export function tel(ritten) {
  return ritten.reduce((t, r) => { for (const k in r) if (typeof r[k] === 'number') t[k] = (t[k] ?? 0) + r[k]; return t; }, {});
}

// De goedkoopste wint. Bij minder dan 2 euro verschil beslist de reistijd (vanaf 10 minuten), daarna de CO2.
export function kiesBeste(opties) { // opties: [naam, { kosten, minuten, co2 }]; bij gelijkspel wint de eerste
  const laagst = Math.min(...opties.map(([, o]) => o.kosten)), goedkoop = opties.filter(([, o]) => o.kosten - laagst < 2);
  if (goedkoop.length === 1) return { keuze: goedkoop[0][0], door: 'kosten' };
  const snelst = Math.min(...goedkoop.map(([, o]) => o.minuten)), snel = goedkoop.filter(([, o]) => o.minuten - snelst < 10);
  if (snel.length === 1) return { keuze: snel[0][0], door: 'reistijd' };
  return { keuze: snel.reduce((a, b) => b[1].co2 < a[1].co2 ? b : a)[0], door: 'uitstoot' };
}
export const advies = (ov, auto) => kiesBeste([['trein', ov], ['auto', auto]]);

// Rond onderdelen zo af dat ze samen precies het afgeronde totaal vormen.
// Een restcent gaat naar het deel met de grootste afrondingsfout, zodat exacte bedragen (parkeren) exact blijven.
export function rondDelen(delen, stap) {
  const n = delen.map(x => Math.round(x / stap)), doel = Math.round(delen.reduce((a, b) => a + b, 0) / stap);
  for (let rest = doel - n.reduce((a, b) => a + b, 0); rest && n.length; rest -= Math.sign(rest)) {
    const fout = delen.map((x, i) => (x / stap - n[i]) * Math.sign(rest));
    n[fout.indexOf(Math.max(...fout))] += Math.sign(rest);
  }
  return n.map(x => x * stap);
}

// Parkeerduur in uren uit vrije invoer: 3, 2,5, 2:30, 2u30 of 90 min.
export function parkeerUren(tekst) {
  const t = String(tekst ?? '').trim().toLowerCase().replace(',', '.');
  const uurMin = t.match(/^(\d+)\s*(?::|u|uur)\s*(\d{1,2})\s*(?:m|min)?$/); if (uurMin) return +uurMin[1] + uurMin[2] / 60;
  const min = t.match(/^(\d+(?:\.\d+)?)\s*(?:m|min|minuten)$/); if (min) return min[1] / 60;
  const uur = t.match(/^(\d*\.?\d+|\d+\.)\s*(?:u|uur)?$/); return uur ? parseFloat(uur[1]) : 0;
}
export const parkeerKosten = (uren, prijs) => Math.round(uren * prijs * 100 + 1e-6) / 100;
