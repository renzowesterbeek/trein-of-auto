import test from 'node:test';
import assert from 'node:assert/strict';
import { afstand, geldig, haalZones, kiesZone, parkeerTarief } from './parkeren.js';

const uur = (bedrag, extra = {}) => [{ van: '20250101', tot: '29991231', vanaf: 0, tm: 999999, bedrag, stap: 1, ...extra }];
const week = ['MAANDAG', 'DINSDAG', 'WOENSDAG', 'DONDERDAG', 'VRIJDAG', 'ZATERDAG'];
const vak = (dag, begin, eind, code, max = 0) => ({ dag, begin: begin * 60, eind: eind * 60, code, max, van: '20250101', tot: '29991231' });
const regel = vakken => ({ van: '20250101', tot: '29991231', vakken });
const zone = (o = {}) => ({ id: 'A', naam: 'A', meter: 0, van: '20250101', tot: '29991231', dagen: {}, tarieven: { U: uur(0.1) }, regels: [regel(week.map(d => vak(d, 9, 23, 'U')))], ...o });
const t = s => new Date(s), kost = (z, a, b) => parkeerTarief(z, t(a), t(b));

test('per minuut, met gratis uren', () => {
  assert.equal(kost(zone(), '2027-01-12T10:00', '2027-01-12T12:30').kosten, 15);
  const r = kost(zone(), '2027-01-12T21:00', '2027-01-13T01:00'); assert.equal(r.kosten, 12); assert.equal(r.uren, 2);
  const zo = kost(zone(), '2027-01-10T10:00', '2027-01-10T14:00'); assert.equal(zo.kosten, 0); assert.ok(Math.abs(zo.uurprijs - 6) < 1e-9);
});
test('dagkaart alleen als die goedkoper is, met losse uren erbuiten', () => {
  const z = zone({ tarieven: { U: uur(0.1), D: uur(30, { stap: 600 }) }, regels: [regel(week.map(d => vak(d, 9, 23, 'U'))), regel(week.map(d => vak(d, 9, 19, 'D')))] });
  assert.equal(kost(z, '2027-01-12T10:00', '2027-01-12T12:00').kosten, 12);
  const r = kost(z, '2027-01-12T09:00', '2027-01-12T21:00'); assert.equal(r.kosten, 42); assert.equal(r.dagkaart, true);
});
test('dagkaart maakt gratis uren niet betaald', () => {
  const z = zone({ tarieven: { U: uur(0.1), D: uur(30, { stap: 1440 }) }, regels: [regel([vak('ZONDAG', 12, 18, 'U')]), regel([vak('ZONDAG', 0, 24, 'D')])] });
  assert.equal(kost(z, '2027-01-10T09:00', '2027-01-10T11:00').kosten, 0);
  assert.equal(kost(z, '2027-01-10T10:00', '2027-01-10T13:00').kosten, 6);
});
test('oplopend tarief en stappen', () => {
  const z = zone({ tarieven: { U: [{ ...uur(4 / 60)[0], tm: 60 }, { ...uur(8 / 60)[0], vanaf: 60 }] } });
  const r = kost(z, '2027-01-12T10:00', '2027-01-12T13:00'); assert.equal(r.kosten, 20); assert.ok(Math.abs(r.uurprijs - 20 / 3) < 1e-9);
  assert.equal(kost(zone({ tarieven: { U: uur(1.22, { stap: 10 }) } }), '2027-01-12T10:00', '2027-01-12T10:15').kosten, 2.44);
});
test('tariefwissel op 1 januari en feestdag van de gemeente', () => {
  const z = zone({ tarieven: { U: [{ ...uur(0.1)[0], tot: '20270101' }, { ...uur(0.2)[0], van: '20270101' }] } });
  assert.equal(kost(z, '2026-12-29T10:00', '2026-12-29T11:00').kosten, 6); assert.equal(kost(z, '2027-01-05T10:00', '2027-01-05T11:00').kosten, 12);
  const f = zone({ dagen: { 20261225: ['FEESTDAG'] }, tarieven: { U: uur(0.1), F: uur(0.02) }, regels: [regel([...week.map(d => vak(d, 9, 23, 'U')), vak('FEESTDAG', 9, 23, 'F')])] });
  assert.equal(kost(f, '2026-12-25T12:00', '2026-12-25T13:00').kosten, 1.2);
  assert.ok(geldig('20261231', '20260101', '20270101')); assert.ok(!geldig('20270101', '20260101', '20270101'));
});
test('zonekeuze: vreemd tarief, te korte duur en te ver weg vallen af', () => {
  const duurZone = zone({ id: 'D', tarieven: { U: uur(0.6) } }), kort = zone({ id: 'K', meter: 10, regels: [regel(week.map(d => vak(d, 9, 23, 'U', 60)))] }), verder = zone({ id: 'V', meter: 500 });
  const a = t('2027-01-12T10:00'), k = (z, uren) => kiesZone(z, a, new Date(+a + uren * 3600e3))?.id;
  assert.equal(k([duurZone, kort, verder], 1), 'K'); assert.equal(k([duurZone, kort, verder], 3), 'V');
  assert.equal(k([kort], 3), 'K'); assert.equal(k([verder], 1), undefined); assert.equal(k([], 1), undefined);
});
test('afstand tot een vlak', () => {
  const w = 'POLYGON ((5 52, 5.01 52, 5.01 52.01, 5 52.01, 5 52))';
  assert.equal(afstand({ lat: 52.005, lon: 5.005 }, w), 0);
  assert.ok(Math.abs(afstand({ lat: 52.011, lon: 5.005 }, w) - 111) < 2);
});
test('ophalen: alleen gemeentecode en zonecodes naar de RDW', async () => {
  const urls = [], haal = async u => { urls.push(String(u)); if (u.includes('pdok')) return { response: { docs: [{ gemeentecode: '0344' }] } }; return []; };
  assert.deepEqual(await haalZones({ lat: 52.09072, lon: 5.1216 }, haal), []);
  assert.ok(urls.filter(u => u.includes('rdw')).every(u => u.includes('344') && !u.includes('52.09')));
});
