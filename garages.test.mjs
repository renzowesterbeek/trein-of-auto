import test from 'node:test';
import assert from 'node:assert/strict';
import { garageTarief, garagesBij, kiesPlek, loopMin } from './parkeren.js';
import { GARAGES, PENR, PEILDATUM } from './plekken.js';

const t = s => new Date(s), g = (stap, bedrag, dag = 0, x = {}) => ({ tarief: [[[0, 999999, bedrag, stap]], dag, x] });
const kost = (gar, a, b) => garageTarief(gar, t(a), t(b));

test('per begonnen stap, tot het dagmaximum', () => {
  assert.equal(kost(g(20, 1.8, 35), '2027-01-12T10:00', '2027-01-12T13:05').kosten, 18);
  const r = kost(g(20, 1.8, 35), '2027-01-12T10:00', '2027-01-12T22:00'); assert.equal(r.kosten, 35); assert.equal(r.dagkaart, true);
  assert.equal(kost(g(20, 1.8, 35), '2027-01-12T10:00', '2027-01-13T11:00').kosten, 35 + 5.4);
  assert.equal(kost(g(20, 1.8), '2027-01-12T10:00', '2027-01-12T10:00').kosten, 0);
});
test('avondmaximum en nachttarief', () => {
  assert.equal(kost(g(15, 2, 30, { avond: [18, 6, 15] }), '2027-01-12T18:00', '2027-01-12T23:30').kosten, 15);
  assert.equal(kost(g(15, 2, 0, { avond: [18, 6, 15] }), '2027-01-12T17:00', '2027-01-12T23:30').kosten, 23);
  assert.equal(kost(g(14, 1, 41, { nacht: [22, 6, 29, 1] }), '2027-01-12T21:32', '2027-01-12T22:58').kosten, 4);
});
test('voordeligste plek, bij klein verschil de kortste loop', () => {
  const p = (id, kosten, meter, maxDuur = 0) => ({ id, kosten, meter, maxDuur });
  assert.equal(kiesPlek([p('a', 20, 0), p('b', 12, 400)]).id, 'b');
  assert.equal(kiesPlek([p('a', 13.5, 0), p('b', 12, 400)]).id, 'a');
  assert.equal(kiesPlek([p('a', 5, 0, 120), p('b', 12, 400), p('c', null, 10)]).id, 'b');
  assert.equal(kiesPlek([p('a', 5, 0, 120)]).id, 'a'); assert.equal(kiesPlek([p('c', null, 10)]), null);
});
test('de lijst: Markthal bij de Markthal, alle locaties in Nederland, alle prijzen geloofwaardig', () => {
  assert.equal(garagesBij({ lat: 51.92, lon: 4.487 }, GARAGES)[0].naam, 'Markthal'); assert.equal(loopMin(650), 11); assert.match(PEILDATUM, /^20\d\d-/);
  for (const [n, lat, lon] of [...GARAGES, ...PENR]) assert.ok(lat > 50.7 && lat < 53.6 && lon > 3.3 && lon < 7.3, n);
  for (const [n, , , tar] of GARAGES) if (tar) for (const d of tar[0]) assert.ok(d[2] * 60 / d[3] <= 15, n);
});
