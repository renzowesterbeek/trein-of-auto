import test from 'node:test';
import assert from 'node:assert/strict';
import { kiesMetPenr, penrKosten, kiesPenr, inCentrum, fietsReis, penrLoont } from './penr.js';
import { kiesBeste, STANDAARD } from './rekenen.js';
import { PENR } from './plekken.js';

const t = s => new Date(s), dam = { lat: 52.3731, lon: 4.8926 }, dom = { lat: 52.0907, lon: 5.1216 }, zuid = { lat: 52.339, lon: 4.873 }, rdam = { lat: 51.925, lon: 4.469 };
const k = (tar, a, b, o = {}) => penrKosten(tar, t(a), t(b), { trein: false, ov: true, personen: 1, naar: dam, ...o });
const adam = { s: 'adam', max: 96 }, utr = { s: 'utr', p: 3, uur: 3, dag: 15.02 }, ns = { s: 'ns', uur: 2.2, dag: 9.75, reis: 3, dd: 5, we: [1, 4] };

test('Amsterdam: 13 of 6 euro, alleen met ov naar het centrum en binnen 96 uur', () => {
  assert.equal(k(adam, '2027-01-12T09:30', '2027-01-12T18:00').kosten, 13); assert.equal(k(adam, '2027-01-12T10:05', '2027-01-12T18:00').kosten, 6);
  assert.equal(k(adam, '2027-01-16T09:30', '2027-01-16T18:00').kosten, 6); assert.equal(k(adam, '2026-12-25T09:30', '2026-12-25T18:00').kosten, 6);
  assert.equal(k(adam, '2027-01-12T09:30', '2027-01-14T09:00').kosten, 19);
  assert.equal(k(adam, '2027-01-12T11:00', '2027-01-12T18:00', { ov: false }), null); assert.equal(k(adam, '2027-01-12T11:00', '2027-01-12T18:00', { naar: zuid }), null);
  assert.equal(k(adam, '2027-01-12T11:00', '2027-01-17T18:00'), null); assert.ok(inCentrum('adam', { lat: 52.3791, lon: 4.8994 }));
});
test('Utrecht: samen op één kaartje, anders het gewone tarief', () => {
  assert.deepEqual(k(utr, '2027-01-12T11:00', '2027-01-12T18:00', { naar: dom }), { kosten: 3, uitleg: 'P+R-tarief', kaart: true });
  assert.equal(k(utr, '2027-01-12T11:00', '2027-01-12T18:00', { naar: dom, personen: 3 }).ovSamen, 5.5);
  assert.equal(k(utr, '2027-01-12T11:00', '2027-01-13T10:00', { naar: dom }).kosten, 15.02); assert.equal(k(utr, '2027-01-12T11:00', '2027-01-12T13:30', { naar: dom, ov: false }).kosten, 9);
});
test('NS en Rotterdam', () => {
  assert.equal(k(ns, '2027-01-12T11:00', '2027-01-12T18:00', { trein: true }).kosten, 5); assert.equal(k(ns, '2027-01-13T11:00', '2027-01-13T18:00', { trein: true }).kosten, 3);
  assert.equal(k(ns, '2027-01-13T11:00', '2027-01-13T12:00', { trein: true }).kosten, 2.2); assert.equal(k(ns, '2027-01-13T11:00', '2027-01-13T18:00').kosten, 9.75);
  assert.equal(k(ns, '2027-01-16T11:00', '2027-01-16T13:00').kosten, 2); assert.equal(k({ s: 'rdam', vrij: 24 }, '2027-01-12T11:00', '2027-01-12T18:00').kosten, 0);
  assert.equal(k({ s: 'rdam', vrij: 24 }, '2027-01-12T11:00', '2027-01-12T12:00', { ov: false }).kosten, 3); assert.equal(k({ s: 'rdam', vrij: 24 }, '2027-01-12T08:00', '2027-01-12T23:00', { ov: false }).kosten, 30); assert.equal(k({ s: 'gratis' }, '2027-01-12T11:00', '2027-01-19T12:00').kosten, 0);
});
test('voorselectie: hooguit drie, dichter bij het doel dan het vertrek, geen omweg', () => {
  const r = kiesPenr(rdam, dam, t('2027-01-12T10:00'), t('2027-01-12T18:00'), ['geen'], STANDAARD, PENR);
  assert.ok(r.length >= 1 && r.length <= 3); assert.ok(r.every(p => p.lat > 51.93)); assert.equal(kiesPenr(rdam, { lat: 51.92, lon: 4.48 }, t('2027-01-12T10:00'), t('2027-01-12T18:00'), ['geen'], STANDAARD, PENR).length, 0);
});
test('fietsen vanaf de P+R tot de ingestelde grens', () => {
  assert.equal(fietsReis({ lat: 52.40415, lon: 4.93422 }, dam, t('2027-01-12T10:00'), 15), null);
  const f = fietsReis({ lat: 52.40415, lon: 4.93422 }, dam, t('2027-01-12T10:00'), 40); assert.ok(f.duration / 60 > 15 && f.duration / 60 < 30);
});
test('P+R wint niet voor een klein bedrag bij veel extra reistijd', () => {
  const o = (kosten, minuten, co2 = 1) => ({ kosten, minuten, co2 }), k = penr => kiesMetPenr({ trein: o(47, 109), auto: o(95, 162), penr }).keuze;
  assert.equal(k(o(45, 206)), 'trein'); assert.equal(k(o(36, 206)), 'penr'); assert.equal(k(o(44, 130)), 'penr'); assert.equal(k(undefined), 'trein');
});
test('beste van drie: kosten, dan tijd, dan uitstoot', () => {
  const o = (kosten, minuten, co2) => ({ kosten, minuten, co2 });
  assert.deepEqual(kiesBeste([['a', o(20, 90, 1)], ['b', o(15, 100, 9)], ['c', o(30, 60, 9)]]), { keuze: 'b', door: 'kosten' });
  assert.deepEqual(kiesBeste([['a', o(16, 80, 9)], ['b', o(15, 100, 1)], ['c', o(30, 60, 0)]]), { keuze: 'a', door: 'reistijd' });
  assert.deepEqual(kiesBeste([['a', o(16, 95, 9)], ['b', o(15, 100, 5)], ['c', o(16.5, 98, 2)]]), { keuze: 'c', door: 'uitstoot' });
});

test('P+R alleen in beeld als hij minstens 5 euro goedkoper is dan de auto', () => {
  assert.equal(penrLoont({ kosten: 20 }, { kosten: 60 }), true);
  assert.equal(penrLoont({ kosten: 55 }, { kosten: 60 }), true);
  assert.equal(penrLoont({ kosten: 55.01 }, { kosten: 60 }), false);
  assert.equal(penrLoont({ kosten: 95.52 }, { kosten: 92.19 }), false);
});
