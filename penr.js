// P+R: met de auto naar een terrein aan de rand, verder met ov of fiets.
import { kiesBeste, afstandKm, feestdag, groepskorting, treinprijs, autoRit } from './rekenen.js';

// Het lage P+R-tarief geldt in Amsterdam en Utrecht alleen als je in het centrum uit- en incheckt.
const CENTRUM = { adam: [52.3702, 4.8952, 2.6], utr: [52.0907, 5.1214, 1.6] };
export const inCentrum = (soort, { lat, lon }) => { const [a, o, km] = CENTRUM[soort]; return afstandKm([a, o], [lat, lon]) <= km; };
const weekend = d => d.getDay() % 6 === 0 || !!feestdag(d);

// Parkeerkosten op een P+R. `reis`: { trein, ov } zegt waarmee je verder reist. Geeft null als het hier niet kan.
export function penrKosten(t, aankomst, vertrek, { trein, ov, personen, naar }) {
  const uren = (vertrek - aankomst) / 3600e3, dagen = Math.max(1, Math.ceil(uren / 24 - 1e-9));
  const gewoon = (uur, dag) => { const vol = Math.floor(uren / 24); return vol * dag + Math.min(dag, Math.ceil((uren - vol * 24) - 1e-9) * uur); };
  if (t.s === 'gratis') return { kosten: 0, uitleg: 'gratis' };
  if (t.s === 'ns') {
    const [uur, dag] = t.we && weekend(aankomst) ? t.we : [t.uur, t.dag], vol = gewoon(uur, dag);
    const reis = (t.dd && [2, 4].includes(aankomst.getDay()) ? t.dd : t.reis) * dagen;
    return trein && reis < vol ? { kosten: reis, uitleg: reis ? 'tarief voor treinreizigers' : 'gratis voor treinreizigers', kaart: true } : { kosten: vol, uitleg: 'gewoon tarief' };
  }
  if (t.s === 'adam') {
    if (!ov || uren > t.max || !inCentrum('adam', naar)) return null;
    const vroeg = !weekend(aankomst) && aankomst.getHours() >= 4 && aankomst.getHours() < 10;
    return { kosten: (vroeg ? 13 : 6) + 6 * (dagen - 1), uitleg: vroeg ? 'aankomst voor 10:00' : dagen > 1 ? `${dagen} dagen` : 'P+R-tarief', kaart: true };
  }
  if (t.s === 'utr') {
    const sluit = new Date(aankomst); sluit.setDate(sluit.getDate() + 1); sluit.setHours(1, 0, 0, 0);
    if (ov && !trein && vertrek <= sluit && inCentrum('utr', naar)) return { kosten: t.p, uitleg: 'P+R-tarief', kaart: true, ...(personen > 1 && { ovSamen: 5.5 }) };
    return { kosten: gewoon(t.uur, t.dag), uitleg: 'gewoon tarief' };
  }
  if (t.s === 'rdam') {
    if (ov && uren <= t.vrij) return { kosten: 0, uitleg: 'gratis met ov', kaart: true };
    return { kosten: Math.floor(uren / 24) * 30 + Math.min(30, Math.ceil((uren % 24) * 60 / 10 - 1e-9) * .5), uitleg: 'gewoon tarief' };
  }
  return null;
}

// Welk terrein het beste is: kosten, met 15 cent per minuut reistijd zodat een veel tragere route niet voor een paar dubbeltjes wint.
export const penrScore = t => t.kosten + t.minuten * .15;
// Een P+R komt alleen in beeld als hij echt goedkoper is dan met de auto naar je bestemming.
export const PENR_VERSCHIL = 5; // euro voor de hele reis
export const penrLoont = (penr, auto) => auto.kosten - penr.kosten >= PENR_VERSCHIL - 1e-9;
// P+R als advies: ruim een half uur langer onderweg moet minstens 10 euro schelen met de beste andere keuze.
export function kiesMetPenr({ penr, ...rest }) {
  const zonder = kiesBeste(Object.entries(rest)); if (!penr) return zonder;
  const met = kiesBeste(Object.entries({ ...rest, penr })), b = rest[zonder.keuze];
  return met.keuze === 'penr' && penr.minuten - b.minuten > 30 && b.kosten - penr.kosten < 10 ? zonder : met;
}

// Voorselectie op een ruwe schatting; alleen deze terreinen gaan naar de reisplanner.
export function kiesPenr(van, naar, heen, terug, abos, inst, lijst, aantal = 3) {
  const p = x => [x.lat, x.lon], totaal = afstandKm(p(van), p(naar)), n = abos.length;
  const korting = groepskorting(abos, heen).reduce((s, k) => s + k.factor, 0);
  const schat = ([naam, lat, lon, tarief]) => {
    const rijden = afstandKm(p(van), [lat, lon]), rest = afstandKm([lat, lon], p(naar));
    if (rijden < 2 || rest < 1 || rest > totaal * .9 || rijden + rest > totaal * 1.35 + 3) return null;
    const trein = rest > 12 || tarief.s === 'ns', km = rijden * 1.3;
    const park = penrKosten(tarief, heen, terug, { trein, ov: true, personen: n, naar }); if (!park) return null;
    const ov = trein ? treinprijs(rest * 1.2, heen) * korting : (1.2 + .25 * rest) * n;
    const kosten = 2 * autoRit(km, 0, heen, inst).kosten + park.kosten + 2 * ov, min = 2 * (km / 65 * 60 + (trein ? 12 + rest / 45 * 60 : 10 + rest / 20 * 60));
    return { naam, lat, lon, tarief, score: penrScore({ kosten, minuten: min }) };
  };
  const uit = [];
  for (const k of lijst.map(schat).filter(Boolean).sort((a, b) => a.score - b.score)) {
    if (uit.every(u => afstandKm([u.lat, u.lon], [k.lat, k.lon]) > 2.5)) uit.push(k);
    if (uit.length === aantal) break;
  }
  return uit;
}

// Rechtstreeks fietsen vanaf het terrein, met een (vouw)fiets in de auto.
export function fietsReis(van, naar, start, maxMin) {
  const min = Math.max(1, Math.round(afstandKm([van.lat, van.lon], [naar.lat, naar.lon]) * 1.3 / 16 * 60)); if (min > maxMin) return null;
  const eind = new Date(+start + min * 60000), stop = (x, name) => ({ name, lat: x.lat, lon: x.lon });
  const leg = { mode: 'BIKE', duration: min * 60, startTime: start.toISOString(), endTime: eind.toISOString(), from: stop(van, 'START'), to: stop(naar, 'END') };
  return { legs: [leg], startTime: leg.startTime, endTime: leg.endTime, duration: min * 60, transfers: 0 };
}
