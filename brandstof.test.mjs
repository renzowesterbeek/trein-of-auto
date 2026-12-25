import test from 'node:test';
import assert from 'node:assert/strict';
import { dagprijzen, eerder, opDag, groepeer, uitersten, as } from './brandstofprijzen/prijzen.js';
const r = (Perioden, a, b = 1, c = .5) => ({ Perioden, BenzineEuro95_1: a, Diesel_2: b, Lpg_3: c });
test('CBS-rijen worden gesorteerd en onbruikbare rijen vallen weg', () => {
  assert.deepEqual(dagprijzen([r('20260102', 2), r('20260101', 1.9, null), r('2026MM01', 3), r('20260103', null, null, null)]), [{ dag: '2026-01-01', benzine: 1.9, diesel: null, lpg: .5 }, { dag: '2026-01-02', benzine: 2, diesel: 1, lpg: .5 }]);
  assert.deepEqual(dagprijzen(null), []);
});
test('een aantal maanden eerder klopt ook aan het eind van een maand en over een jaarwisseling', () => {
  assert.deepEqual([['2026-03-31', 1], ['2028-03-31', 1], ['2026-01-15', 1], ['2026-12-21', 12], ['2026-12-21', 60]].map(x => eerder(...x)), ['2026-02-28', '2028-02-29', '2025-12-15', '2025-12-21', '2021-12-21']);
});
test('gemiddelden per week en maand slaan ontbrekende prijzen over', () => {
  const d = dagprijzen([r('20261220', 2), r('20261221', 2.1, null), r('20261222', 2.3), r('20270101', 3)]); // zondag, maandag, dinsdag
  const w = groepeer(d, 'week'); assert.deepEqual(w.map(x => [x.van, x.tot]), [['2026-12-20', '2026-12-20'], ['2026-12-21', '2026-12-22'], ['2027-01-01', '2027-01-01']]);
  assert.ok(Math.abs(w[1].benzine - 2.2) < 1e-9); assert.equal(w[1].diesel, 1); assert.equal(groepeer(d, 'maand').length, 2); assert.equal(opDag(d, '2026-12-25').dag, '2026-12-22'); assert.equal(opDag(d, '2020-01-01'), null);
  const u = uitersten(d, 'benzine'); assert.deepEqual([u.laag.dag, u.hoog.dag], ['2026-12-20', '2027-01-01']);
});
test('de as heeft ronde stappen en omvat alle prijzen', () => {
  assert.deepEqual(as(.435, 2.599), [0, .5, 1, 1.5, 2, 2.5, 3]); assert.deepEqual(as(1, 2), [1, 1.2, 1.4, 1.6, 1.8, 2]);
  for (const [a, b] of [[.95, 2.47], [1.01, 1.03], [2, 2]]) { const x = as(a, b); assert.ok(x[0] <= a && x.at(-1) >= b && x.length <= 8); }
});
