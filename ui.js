// Capa EXCLUSIVAMENTE visual de DRUM TUNER PRO.
// No importa ni modifica app.js / dsp.js: solo decora el DOM que app.js ya genera,
// resalta la barra inferior y maneja la pantalla de créditos.
// Los valores de fábrica de abajo se usan únicamente para MOSTRARLOS al lado de los editables.

const FACTORY = {
  bombo: { name: 'Bombo', size: 22, hz: 50 },
  redoblante: { name: 'Redoblante', size: 14, hz: 185 },
  tom1: { name: 'Tom 1', size: 10, hz: 120 },
  tom2: { name: 'Tom 2', size: 12, hz: 100 },
  piso: { name: 'Tom de piso', size: 16, hz: 65 },
};
const IDS = Object.keys(FACTORY);
const $ = (id) => document.getElementById(id);
const art = (id, cls = 'art') => `<svg class="${cls}" aria-hidden="true"><use href="#art-${id}"/></svg>`;
const hz = (v) => `${v.toLocaleString('es-AR', { maximumFractionDigits: 1 })} Hz`;
const chev = '<svg class="ic chev" aria-hidden="true"><use href="#i-chev"/></svg>';

/* ---------- Estado de navegación (solo lectura del hash) ---------- */
let lastDrum = 'bombo';
function viewFromHash() {
  const [page, id] = location.hash.slice(1).split('/');
  if (page === 'afinar' && IDS.includes(id)) return { view: 'tuner', id };
  return { view: page === 'ajustes' ? 'settings' : page === 'ayuda' ? 'help' : 'home' };
}

function syncNav() {
  const { view, id } = viewFromHash();
  if (id) lastDrum = id;
  document.querySelectorAll('#tabbar a').forEach((a) => {
    const on = a.dataset.nav === view;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('tabbar').querySelector('[data-nav=tuner]').setAttribute('href', `#afinar/${lastDrum}`);
  $('t-art').innerHTML = `<use href="#art-${lastDrum}"/>`;
  document.body.dataset.view = view;
  document.querySelectorAll('#kit .drum').forEach((b) => b.classList.toggle('selected', b.dataset.id === lastDrum));
}

/* ---------- Tarjetas de tambores ---------- */
function decorateKit() {
  document.querySelectorAll('#kit .drum:not([data-deco])').forEach((btn) => {
    const id = btn.dataset.id;
    const f = FACTORY[id];
    const m = /B\s*([\d.,]+)\s*·\s*R\s*([\d.,]+)/.exec(btn.querySelector('em')?.textContent || '');
    const name = btn.querySelector('strong')?.textContent || f.name;
    const size = btn.querySelector('small')?.textContent || `${f.size}"`;
    const b = m ? `${m[1]} Hz` : '', r = m ? `${m[2]} Hz` : '';
    btn.dataset.deco = '1';
    btn.classList.toggle('selected', id === lastDrum);
    btn.innerHTML = `${art(id)}<span class="meta"><strong>${name}</strong><small class="pill">${size.replace('"', '″')}</small>` +
      `<span class="freqs"><span class="fq"><i>Batidor</i><b>${b}</b></span><span class="fq"><i>Resonante</i><b>${r}</b></span></span></span>${chev}`;
  });
}

/* ---------- Pantalla de configuración ---------- */
const num = (s) => Number(String(s).trim().replace(',', '.'));

function refreshCard(card) {
  let any = false;
  card.querySelectorAll('label').forEach((lab) => {
    const input = lab.querySelector('input');
    if (!input) return;
    const fac = FACTORY[input.dataset.drum].hz;
    const v = num(input.value);
    if (input.value.trim() === '' || !Number.isFinite(v)) return;
    const mod = Math.abs(v - fac) > 1e-9;
    any = any || mod;
    lab.classList.toggle('mod', mod);
    const cap = lab.querySelector('.fac');
    if (cap) cap.textContent = mod ? `Fábrica: ${hz(fac)}` : 'Valor de fábrica';
  });
  card.classList.toggle('mod', any);
}

function decorateEditor() {
  document.querySelectorAll('#editor .card:not([data-deco])').forEach((card) => {
    card.dataset.deco = '1';
    const first = card.querySelector('input');
    const id = first?.dataset.drum;
    if (!id) return;
    const f = FACTORY[id];
    const h3 = card.querySelector('h3');
    h3.innerHTML = `${art(id, 'thumb')}<span class="nm"><strong>${f.name}</strong><small class="pill">${f.size}″</small></span><span class="badge">Modificado</span>`;
    card.querySelectorAll('label').forEach((lab) => {
      const cap = document.createElement('small');
      cap.className = 'fac';
      lab.appendChild(cap);
    });
    refreshCard(card);
  });
}

function renderFactory() {
  $('factory').innerHTML = IDS.map((id) => {
    const f = FACTORY[id];
    return `<div class="card frow">${art(id, 'thumb')}<span class="nm"><strong>${f.name}</strong><small class="pill">${f.size}″</small></span>` +
      `<span class="fq"><i>Batidor</i><b>${hz(f.hz)}</b></span><span class="fq"><i>Resonante</i><b>${hz(f.hz)}</b></span></div>`;
  }).join('');
}

function setSettingsView(v) {
  const s = $('settings');
  s.dataset.view = v;
  $('editor').hidden = v !== 'current';
  $('factory').hidden = v !== 'factory';
  document.querySelectorAll('#vtabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  $('vlead').textContent = v === 'factory'
    ? 'Referencia de solo lectura. Para volver a ellos, usá “Restaurar valores de fábrica”.'
    : 'Tocá un valor para editarlo. Se guarda solo en este teléfono.';
}

/* ---------- Créditos ---------- */
function setupCredits() {
  const box = $('credits');
  const brand = $('brand');
  const inertTargets = ['main', 'header.top', '#tabbar'].map((q) => document.querySelector(q));
  let open = false;

  const show = () => {
    if (open) return;
    open = true;
    box.hidden = false;
    inertTargets.forEach((e) => e && (e.inert = true));
    brand.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('open')));
    $('cr-back').focus({ preventScroll: true });
  };
  const hide = () => {
    if (!open) return;
    open = false;
    box.classList.remove('open');
    inertTargets.forEach((e) => e && (e.inert = false));
    brand.setAttribute('aria-expanded', 'false');
    brand.focus({ preventScroll: true });
    const done = () => { if (!open) box.hidden = true; };
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) done(); else setTimeout(done, 380);
  };

  brand.addEventListener('click', show);
  $('cr-back').addEventListener('click', hide);
  $('cr-x').addEventListener('click', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}

/* ---------- Arranque ---------- */
new MutationObserver(decorateKit).observe($('kit'), { childList: true });
new MutationObserver(decorateEditor).observe($('editor'), { childList: true });
const ed = $('editor');
ed.addEventListener('input', (e) => { const c = e.target.closest('.card'); if (c) setTimeout(() => refreshCard(c), 0); });
ed.addEventListener('focusout', (e) => { const c = e.target.closest('.card'); if (c) setTimeout(() => refreshCard(c), 0); });
document.querySelectorAll('#vtabs button').forEach((b) => b.addEventListener('click', () => setSettingsView(b.dataset.v)));
window.addEventListener('hashchange', syncNav);

renderFactory();
decorateKit();
decorateEditor();
syncNav();
setupCredits();
