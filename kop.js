// De knop Log in of Log uit rechtsboven. De echte sessie zit in een koekje dat scripts niet kunnen lezen; dit onthoudt alleen welke knop past.
const knop = document.getElementById('log'), basis = knop.dataset.basis ?? '', hier = knop.dataset.naar ?? '';
export const ingelogd = () => { try { return !!JSON.parse(localStorage.getItem('toa-account')); } catch { return false; } };
export const naarInloggen = doel => { location.href = `${basis}inloggen/${doel ? `?naar=${doel}` : ''}`; };
export function tekenKop() { knop.textContent = ingelogd() ? 'Log uit' : 'Log in'; knop.hidden = false; }
export async function logUit() {
  knop.disabled = true; await fetch('/api/uit', { method: 'POST' }).catch(() => {});
  try { for (const k of ['account', 'gelijk']) localStorage.removeItem(`toa-${k}`); } catch {}
  location.reload();
}
knop.addEventListener('click', () => ingelogd() ? logUit() : naarInloggen(hier));
tekenKop();
