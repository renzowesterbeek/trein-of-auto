import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from './rekenen.js';
const di10 = new Date(2027, 0, 12, 10, 0), di8 = new Date(2027, 0, 12, 8, 0), za = new Date(2027, 0, 16, 8, 0);
const bijna = (a, b, m = 0.01) => assert.ok(Math.abs(a - b) <= m, `${a} ≠ ${b}`);

test('NS-prijslijst: vaste punten uit de tabel', () => {
  for (const [e, p] of [[8,3],[23,6.4],[67,16.4],[86,20.2],[150,28.8],[200,33.3]]) assert.equal(r.treinprijs(e, di10), p);
});
test('treinprijs: minimum, maximum en bekende trajecten (gemeten spoor-km → NS-prijs 2026)', () => {
  assert.equal(r.treinprijs(0, di10), 0);
  assert.equal(r.treinprijs(5, di10), 3);
  assert.equal(r.treinprijs(300, di10), 33.3);
  for (const [km, prijs] of [[14.5,4.4],[15.4,4.6],[19.9,5.8],[21.5,6.0],[22.8,6.4],[27.2,7.8],[36.9,9.6],[66.9,16.2],[104.4,23.4]])
    bijna(r.treinprijs(km, di10), prijs, prijs * 0.07); // Leiden–Schiphol zit er 6,4% onder
});
test('treinprijs stijgt per 1 juni 2027', () => bijna(r.treinprijs(23, new Date(2027, 5, 1)), 6.7, 0.001));
test('spits en weekend', () => {
  assert.ok(r.isSpits(di8)); assert.ok(!r.isSpits(di10)); assert.ok(!r.isSpits(za));
  assert.ok(r.isWeekend(new Date(2027, 0, 15, 19, 0))); assert.ok(!r.isWeekend(new Date(2027, 0, 15, 12, 0)));
});
test('abonnementen', () => {
  assert.deepEqual(r.kortingsfactor('geen', di10), { zelf: 1, mee: 1 });
  assert.deepEqual(r.kortingsfactor('dalvoordeel', di10), { zelf: 0.6, mee: 0.6 });
  assert.deepEqual(r.kortingsfactor('dalvoordeel', di8), { zelf: 1, mee: 1 });
  assert.equal(r.kortingsfactor('weekendvrij', za).zelf, 0);
  assert.equal(r.kortingsfactor('altijdvrij', di8).zelf, 0);
});
test('Weekend Vrij: gratis in het weekend, vol tarief doordeweeks, meereizigers 40% korting in het weekend', () => {
  assert.deepEqual(r.kortingsfactor('weekendvrij', za), { zelf: 0, mee: 0.6 });
  assert.deepEqual(r.kortingsfactor('weekendvrij', di10), { zelf: 1, mee: 0.6 });
});
test('autorit van 100 km met de voorbeeldauto bij 10.000 km per jaar', () => {
  const S = { ...r.STANDAARD, afschrijving: 756, kmJaar: 10000 };
  const a = r.autoRit(100, 60, di10, S);
  bijna(a.brandstof, 11.89); bijna(a.slijtage, 3); bijna(a.onderhoud, 4.5); bijna(a.co2Uitlaat + a.co2Productie, a.co2, 1e-9); bijna(a.afschrijving, 7.56); bijna(a.kosten, 26.95); bijna(a.co2, 15.97); bijna(a.minuten, 63);
  bijna(r.autoRit(100, 60, di8, S).minuten, 75);
});
const plek = (name, lat, lon) => ({ name, lat, lon });
const leg = (mode, a, b, t, agencyName, extra = {}) => ({ mode, from: a, to: b, startTime: t.toISOString(), agencyName, ...extra });
const R = plek('Rotterdam Centraal', 51.925, 4.469), S = plek('Schiphol Airport', 52.309, 4.761), X = plek('X', 51.92, 4.48);
test('ov-reis: één opstaptarief per keten, korting alleen op de trein, toeslag op de HSL', () => {
  const it = { duration: 3600, legs: [leg('SUBWAY', X, R, di10, 'RET'), leg('TRAM', R, X, di10, 'RET'), leg('REGIONAL_RAIL', R, S, di10, 'NS')] };
  const een = r.ovReis(it, ['geen']), dal = r.ovReis(it, ['dalvoordeel']), twee = r.ovReis(it, ['geen', 'geen']);
  bijna(een.stads, 1.21 + een.stadsKm * 0.186, 1e-9);
  bijna(een.toeslag, 3.2); bijna(een.vol, 16.4); // Schiphol–Rotterdam, 67 eenheden
  bijna(dal.trein, een.trein * 0.6, 1e-9); bijna(dal.stads, een.stads, 1e-9);
  bijna(twee.kosten, een.kosten * 2, 1e-9);
});
test('polyline heen: bekend voorbeeld', () => assert.deepEqual(r.decodeer('_p~iF~ps|U_ulLnnqC', 5), [[38.5, -120.2], [40.7, -120.95]]));
const fiets = (a, b, t, min) => ({ ...leg('BIKE', a, b, t), duration: min * 60, endTime: new Date(+t + min * 6e4).toISOString() });
const maak = (legs, van, tot, transfers = 0) => ({ legs, transfers, startTime: van.toISOString(), endTime: tot.toISOString(), duration: (tot - van) / 1000 });
const na = (d, m) => new Date(+d + m * 6e4), T = (a, b, t) => leg('REGIONAL_RAIL', a, b, t, 'NS');
test('fiets telt bij een trein of metro, niet bij een losse halte', () => {
  assert.ok(r.fietsBijTrein({ legs: [fiets(X, R, di10, 10), T(R, S, di10), fiets(S, X, di10, 5)] }));
  assert.ok(!r.fietsBijTrein({ legs: [fiets(X, R, di10, 3), leg('BUS', R, S, di10), T(R, S, di10)] }));
  assert.ok(r.fietsBijTrein({ legs: [leg('BUS', X, R, di10), leg('SUBWAY', R, S, di10), fiets(S, X, di10, 9)] })); // Ilpendam–Noordhollandstraat: metro naar Zuid, dan fietsen
  assert.ok(r.fietsBijTrein({ legs: [fiets(X, R, di10, 9), leg('WALK', R, R, di10), leg('SUBWAY', R, S, di10)] }));
  assert.ok(!r.fietsBijTrein({ legs: [leg('SUBWAY', R, S, di10), leg('TRAM', S, X, di10), fiets(X, R, di10, 2)] }));
});
test('terugreis krijgt de fietsstukken omgekeerd terug', () => {
  const heen = maak([fiets(X, R, di10, 10), T(R, S, na(di10, 10)), fiets(S, X, na(di10, 40), 5)], di10, na(di10, 45));
  const t = r.metFietsTerug(maak([T(S, R, na(di10, 300))], na(di10, 300), na(di10, 330)), heen);
  assert.deepEqual(t.legs.map(l => l.mode), ['BIKE', 'REGIONAL_RAIL', 'BIKE']);
  assert.equal(t.duration, 45 * 60); assert.equal(t.legs[0].to.name, 'Schiphol Airport'); assert.equal(t.legs[2].from.name, 'Rotterdam Centraal');
});
test('OV-fiets alleen als hij minstens 5 minuten scheelt', () => {
  const lopen = m => maak([T(R, S, di10), leg('WALK', S, X, di10)], di10, na(di10, 40 + m)), ov = maak([T(R, S, di10), fiets(S, X, di10, 2)], di10, na(di10, 42));
  assert.ok(!r.fietsNa(r.besteReis([lopen(4), ov], di10, 'OV'))); assert.ok(r.fietsNa(r.besteReis([lopen(15), ov], di10, 'OV')));
});
test('OV-fiets per 24 uur per persoon', () => {
  bijna(r.ovFietsKosten(di10, na(di10, 480), 1), 4.95); bijna(r.ovFietsKosten(di10, na(di10, 1500), 2), 19.8);
});
test('advies: goedkoopste wint, dan reistijd, dan CO2', () => {
  const x = (kosten, minuten, co2) => ({ kosten, minuten, co2 });
  assert.deepEqual(r.advies(x(10, 90, 1), x(20, 60, 9)), { keuze: 'trein', door: 'kosten' });
  assert.deepEqual(r.advies(x(20, 60, 1), x(10, 90, 9)), { keuze: 'auto', door: 'kosten' });
  assert.deepEqual(r.advies(x(16, 80, 1), x(17, 60, 9)), { keuze: 'auto', door: 'reistijd' });
  assert.deepEqual(r.advies(x(16, 62, 1), x(15, 60, 9)), { keuze: 'trein', door: 'uitstoot' });
});
test('onderdelen tellen op tot het totaal', () => {
  const it = { duration: 3600, legs: [{ ...leg('SUBWAY', X, R, di10, 'RET'), duration: 600 }, { ...leg('REGIONAL_RAIL', R, S, di10, 'NS'), duration: 1800 }] };
  const o = r.ovReis(it, ['dalvoordeel', 'geen', 'altijdvrij']);
  bijna(o.minTrein + o.minStads + o.minWacht, 60, 1e-9); assert.equal(o.minWacht, 20);
  bijna(o.kaartje0 + o.kaartje1 + o.kaartje2 + o.stads + o.toeslag, o.kosten, 1e-9); bijna(o.co2Trein + o.co2Stads, o.co2, 1e-9);
  const d = r.rondDelen([1.4, 1.4, 1.4], 1); assert.equal(d.reduce((a, b) => a + b), 4);
  assert.deepEqual(r.rondDelen([], 1), []);
  const p = r.rondDelen([14.2349, 3.5949, 6.7349, 11.3049, 50], 0.01); // parkeren blijft exact
  assert.equal(p[4], 50); assert.equal(Math.round(p.reduce((a, b) => a + b) * 100), 8587);
});
test('abonnement per persoon', () => {
  const f = (a, d) => r.groepskorting(a, d).map(x => x.factor);
  assert.deepEqual(f(['weekendvrij', 'geen'], za), [0, 0.6]);           // samenreiskorting
  assert.deepEqual(f(['geen', 'weekendvrij'], za), [0.6, 0]);           // volgorde maakt niet uit
  assert.deepEqual(f(['weekendvrij', 'geen'], di10), [1, 0.6]);          // Weekend Vrij geeft ook doordeweeks in de daluren
  assert.deepEqual(f(['weekendvrij', 'geen'], di8), [1, 1]);            // spits
  assert.deepEqual(f(['weekendvrij', 'weekendvrij'], di10), [0.6, 0.6]); // over en weer
  assert.deepEqual(r.groepskorting(['weekendvrij', 'geen'], za).map(x => x.reden), ['vrij', 'samen']);
  assert.deepEqual(f(['weekendvrij', 'dalvoordeel'], di10), [0.6, 0.6]); // Dal Voordeel neemt de ander mee
  assert.deepEqual(f(['weekendvrij', 'dalvrij'], di8), [1, 1]);         // spits
  assert.deepEqual(f(['dalvoordeel', 'geen', 'geen', 'geen', 'geen'], di10), [0.6, 0.6, 0.6, 0.6, 1]); // drie mee
  assert.deepEqual(f(['geen', 'geen'], za), [1, 1]);
});
test('feestdagen volgens de NS-lijst van 2026 en 2027', () => {
  const lijst = j => { const u = []; for (let d = new Date(j, 0, 1, 12); d.getFullYear() === j; d.setDate(d.getDate() + 1)) if (r.feestdag(d)) u.push(`${d.getDate()}-${d.getMonth() + 1}`); return u; };
  assert.deepEqual(lijst(2026), ['1-1', '3-4', '5-4', '6-4', '27-4', '14-5', '24-5', '25-5', '25-12', '26-12']);
  assert.deepEqual(lijst(2027), ['1-1', '26-3', '28-3', '29-3', '27-4', '6-5', '16-5', '17-5', '25-12', '26-12']);
  assert.equal(r.feestdag(new Date(2030, 4, 5)), 'Bevrijdingsdag');
  const kerst = new Date(2026, 11, 25, 8, 0); // vrijdag, normaal spits
  assert.ok(!r.isSpits(kerst)); assert.deepEqual(r.groepskorting(['weekendvrij', 'geen'], kerst).map(x => x.factor), [0, 0.6]);
  assert.ok(r.isWeekend(new Date(2027, 3, 28, 3, 0))); assert.ok(!r.isWeekend(new Date(2027, 3, 28, 5, 0))); // nacht na Koningsdag
});
test('samenreiskorting wordt maximaal gebruikt', () => {
  const soorten = ['geen', 'dalvoordeel', 'weekendvrij', 'weekendvrijdal', 'dalvrij', 'altijdvrij'];
  const groepen = n => n ? groepen(n - 1).flatMap(g => soorten.map(s => [...g, s])) : [[]];
  for (let n = 1; n <= 5; n++) for (const g of groepen(n)) for (const d of [di10, za]) {
    const k = r.groepskorting(g, d), gevers = g.filter(a => a !== 'geen').length;
    const vol = k.filter(x => x.reden === 'vol').length, nodig = g.filter(a => r.kortingsfactor(a, d).zelf > 0.6).length;
    const max = gevers === 0 ? 0 : gevers === 1 ? Math.min(3, g.filter(a => a === 'geen').length) : nodig;
    assert.equal(nodig - vol, max, g.join());
  }
});

test('parkeren: duur keer prijs per uur', async () => {
  const { parkeerUren, parkeerKosten } = await import('./rekenen.js');
  for (const [in_, uit] of [['3', 3], ['2,5', 2.5], ['2.5', 2.5], ['2:30', 2.5], ['2u30', 2.5], ['3 uur', 3], ['90 min', 1.5], ['0,5', 0.5], ['', 0], ['abc', 0], ['-2', 0]]) assert.equal(parkeerUren(in_), uit, in_);
  assert.equal(parkeerKosten(2.5, 4.5), 11.25);
  assert.equal(parkeerKosten(3, 7.55), 22.65);
  assert.equal(parkeerKosten(0, 5), 0);
});

test('pompprijs: nieuwste geldige dag van het CBS', () => {
  const d = (Perioden, BenzineEuro95_1) => ({ Perioden, BenzineEuro95_1 });
  assert.deepEqual(r.pompprijs([d('20261221', 2.088), d('20261220', 2.084), d('20261222', null), d('20261223', 0), d('2026MM12', 2.1)]), { prijs: 2.088, dag: '2026-12-21' });
  assert.equal(r.pompprijs([]), null); assert.equal(r.pompprijs(undefined), null);
});

test('OV-fiets alleen bij een uitgiftepunt', () => {
  const it = { legs: [{ mode: 'REGIONAL_RAIL' }, { mode: 'BIKE', from: { lat: 52.0894, lon: 5.1101 } }] };
  assert.ok(r.kanOvFiets(it, [[52.0899, 5.1090]])); assert.ok(!r.kanOvFiets(it, [[52.10, 5.12]])); assert.ok(r.kanOvFiets({ legs: [{ mode: 'WALK' }] }, []));
});
test('vanaf het station: 15 cent per minuut', () => {
  const x = (kosten, minuten) => ({ kosten, minuten });
  assert.equal(r.kiesNaStation(x(0, 100), x(4.95, 60)), 'ovfiets'); assert.equal(r.kiesNaStation(x(0, 100), x(4.95, 80)), 'ov'); assert.equal(r.kiesNaStation(x(5.6, 90), x(4.95, 90)), 'ovfiets');
  assert.equal(r.kiesNaStation(x(3.2, 119), x(4.95, 100)), 'ovfiets'); assert.equal(r.kiesNaStation(x(6.4, 119), x(9.9, 100), 2), 'ovfiets'); // gelijk advies voor twee personen
});
