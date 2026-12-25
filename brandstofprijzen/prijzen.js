// Rekenwerk voor de pagina met brandstofprijzen. Bron: CBS-tabel 80416ned, gewogen gemiddelde dagprijzen.
export const SOORTEN = { benzine: ['Benzine', 'BenzineEuro95_1'], diesel: ['Diesel', 'Diesel_2'], lpg: ['LPG', 'Lpg_3'] };
const M = Object.keys(SOORTEN);

export function dagprijzen(rijen) {
  const uit = [];
  for (const r of rijen ?? []) {
    const m = /^(\d{4})(\d\d)(\d\d)$/.exec(r.Perioden); if (!m) continue;
    const p = { dag: `${m[1]}-${m[2]}-${m[3]}` }; for (const s of M) p[s] = Number(r[SOORTEN[s][1]]) || null;
    if (M.some(s => p[s])) uit.push(p);
  }
  return uit.sort((a, b) => a.dag < b.dag ? -1 : 1);
}
// Zelfde datum een aantal maanden eerder; 31 maart min een maand wordt eind februari.
export function eerder(dag, maanden) {
  const [j, m, d] = dag.split('-').map(Number), laatste = new Date(Date.UTC(j, m - maanden, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 - maanden, Math.min(d, laatste))).toISOString().slice(0, 10);
}
export const opDag = (reeks, dag) => reeks.findLast(p => p.dag <= dag) ?? null;
// Gemiddelde per week (vanaf maandag) of maand; van en tot zijn de eerste en laatste dag die meetellen.
export function groepeer(reeks, per) {
  if (per === 'dag') return reeks.map(p => ({ ...p, van: p.dag, tot: p.dag }));
  const sleutel = per === 'maand' ? d => d.slice(0, 7) : d => { const t = new Date(`${d}T00:00Z`); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); };
  const g = new Map(); for (const p of reeks) { const k = sleutel(p.dag); g.has(k) ? g.get(k).push(p) : g.set(k, [p]); }
  return [...g.values()].map(ps => { const o = { van: ps[0].dag, tot: ps.at(-1).dag }; for (const s of M) { const w = ps.map(p => p[s]).filter(Boolean); o[s] = w.length ? w.reduce((a, b) => a + b) / w.length : null; } return o; });
}
export function uitersten(reeks, soort) {
  let laag = null, hoog = null; for (const p of reeks) if (p[soort]) { if (!laag || p[soort] < laag[soort]) laag = p; if (!hoog || p[soort] > hoog[soort]) hoog = p; }
  return { laag, hoog };
}
// Ronde aslijnen rond de laagste en hoogste prijs.
export function as(laag, hoog, aantal = 5) {
  const stap = [.02, .05, .1, .2, .25, .5, 1].find(s => (hoog - laag) / s <= aantal) ?? 1, rond = x => Math.round(x * 100) / 100;
  const van = rond(Math.floor(laag / stap + 1e-9) * stap), tot = rond(Math.ceil(hoog / stap - 1e-9) * stap), uit = [];
  for (let i = 0; rond(van + i * stap) <= tot; i++) uit.push(rond(van + i * stap)); return uit;
}
