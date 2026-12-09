import { analyzeHit, HitDetector, SENSITIVITY } from './dsp.js';

const DRUMS = [
  { id: 'bombo', name: 'Bombo', size: 22, hz: 50 },
  { id: 'redoblante', name: 'Redoblante', size: 14, hz: 185 },
  { id: 'tom1', name: 'Tom 1', size: 10, hz: 120 },
  { id: 'tom2', name: 'Tom 2', size: 12, hz: 100 },
  { id: 'piso', name: 'Tom de piso', size: 16, hz: 65 },
];
const HEADS = { batidor: 'batidor', resonante: 'resonante' };
const KEY = 'drumTunerPro.v1';
const MIN_HZ = 30, MAX_HZ = 500;

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 1) => v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const short = (v) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 });
const validHz = (v) => Number.isFinite(v) && v >= MIN_HZ && v <= MAX_HZ;

/* ---------- Guardado ---------- */
const factory = () => ({
  targets: Object.fromEntries(DRUMS.map((d) => [d.id, { batidor: d.hz, resonante: d.hz }])),
  tolerance: 1,
  sensitivity: 'normal',
  guided: true,
  head: 'batidor',
});

function load() {
  const s = factory();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!saved) return s;
    for (const d of DRUMS) for (const h in HEADS) {
      const v = saved.targets?.[d.id]?.[h];
      if (validHz(v)) s.targets[d.id][h] = v;
    }
    if ([0.5, 1, 2, 3].includes(saved.tolerance)) s.tolerance = saved.tolerance;
    if (saved.sensitivity in SENSITIVITY) s.sensitivity = saved.sensitivity;
    if (typeof saved.guided === 'boolean') s.guided = saved.guided;
    if (saved.head in HEADS) s.head = saved.head;
  } catch { /* almacenamiento bloqueado o dañado: se usan los de fábrica */ }
  return s;
}

let state = load();
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    $('savestate').textContent = 'Cambios guardados.';
  } catch {
    $('savestate').textContent = 'No se pudo guardar: revisá que no estés en modo incógnito.';
  }
}

let current = DRUMS[0];
let reading = null;
const history = {};
const target = () => state.targets[current.id][state.head];
const histKey = () => `${current.id}:${state.head}`;

/* ---------- Pantallas ---------- */
function drumSvg(d) {
  const r = 18 + d.size;
  const count = d.size > 12 ? 10 : 8;
  const lugs = Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI;
    return `<circle cx="${50 + Math.cos(t) * r}" cy="${42 + Math.sin(t) * r}" r="2.6" fill="#c9d1dc"/>`;
  }).join('');
  return `<svg viewBox="0 0 100 84" aria-hidden="true"><circle cx="50" cy="42" r="${r}" fill="#e9e4d8" stroke="#ffb020" stroke-width="3"/><circle cx="50" cy="42" r="${r * 0.28}" fill="none" stroke="#8d877a" stroke-dasharray="3 3"/>${lugs}</svg>`;
}

function renderHome() {
  $('kit').innerHTML = DRUMS.map((d) => {
    const t = state.targets[d.id];
    return `<button class="drum ${d.id}" data-id="${d.id}">${drumSvg(d)}<strong>${d.name}</strong><small>${d.size}"</small><em>B ${short(t.batidor)} · R ${short(t.resonante)} Hz</em></button>`;
  }).join('');
}

function renderEditor() {
  $('editor').innerHTML = DRUMS.map((d) => `<div class="card"><h3>${d.name} ${d.size}"</h3>${Object.keys(HEADS).map((h) =>
    `<label>Parche ${h}<span><input inputmode="decimal" autocomplete="off" data-drum="${d.id}" data-head="${h}" value="${short(state.targets[d.id][h])}" aria-label="${d.name} ${h} en Hz"> Hz</span></label>`).join('')}</div>`).join('');
  $('tol').value = String(state.tolerance);
  $('sens').value = state.sensitivity;
}

/** Valida mientras se escribe y guarda cada valor válido. Acepta coma o punto. */
function bindHzInput(input, get, set) {
  input.addEventListener('input', () => {
    const v = Number(input.value.trim().replace(',', '.'));
    const ok = input.value.trim() !== '' && validHz(v);
    input.classList.toggle('bad', !ok);
    if (ok) { set(Math.round(v * 10) / 10); save(); }
    else $('savestate').textContent = `Ingresá un valor entre ${MIN_HZ} y ${MAX_HZ} Hz.`;
  });
  input.addEventListener('blur', () => { input.value = short(get()); input.classList.remove('bad'); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
}

function renderTuner() {
  $('t-name').textContent = current.name;
  $('t-size').textContent = `${current.size} pulgadas`;
  $('t-headname').textContent = state.head;
  if (document.activeElement !== $('t-target')) $('t-target').value = short(target());
  $('f-target').textContent = `${short(target())} Hz`;
  $('guided').checked = state.guided;
  $('rangetxt').textContent = state.guided
    ? `Busca entre ${Math.round(target() * 0.65)} y ${Math.round(target() * 1.55)} Hz`
    : `Busca la nota más grave entre ${MIN_HZ} y 600 Hz`;
  document.querySelectorAll('#heads button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.head === state.head)));
  renderReading();
  renderHistory();
}

const span = () => Math.max(10, target() * 0.2);
const angle = (diff) => Math.max(-1, Math.min(1, diff / span())) * 90;

function renderReading() {
  const t = target();
  $('s-lo').textContent = `−${Math.round(span())} Hz`;
  $('s-hi').textContent = `+${Math.round(span())} Hz`;
  const a = Math.max(1.5, angle(state.tolerance));
  const pt = (deg) => { const r = (deg * Math.PI) / 180; return `${150 + 120 * Math.sin(r)} ${150 - 120 * Math.cos(r)}`; };
  $('zone').setAttribute('d', `M${pt(-a)} A120 120 0 0 1 ${pt(a)}`);

  if (!reading) {
    $('meter').dataset.state = 'idle';
    $('f-det').textContent = '––';
    $('f-diff').textContent = '––';
    $('needle').style.transform = 'rotate(0deg)';
    $('verdict').textContent = mic ? 'Golpeá el centro' : 'Activá el micrófono';
    return;
  }
  const f = Math.round(reading.freq * 10) / 10;
  const diff = Math.round((f - t) * 10) / 10;
  const doubt = reading.confidence === 'baja';
  const st = doubt ? 'idle' : Math.abs(diff) <= state.tolerance ? 'ok' : diff < 0 ? 'low' : 'high';
  $('meter').dataset.state = st;
  $('f-det').textContent = fmt(f);
  $('f-diff').textContent = `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${fmt(Math.abs(diff))} Hz`;
  $('needle').style.transform = `rotate(${angle(diff)}deg)`;
  $('verdict').textContent = doubt ? 'Lectura dudosa: repetí el golpe'
    : st === 'ok' ? '✓ EN OBJETIVO'
    : st === 'low' ? '▼ MÁS GRAVE: falta subir' : '▲ MÁS AGUDO: hay que bajar';
}

function renderHistory() {
  const list = history[histKey()] || [];
  $('hist').innerHTML = list.map((r) => `<li class="${r.confidence === 'baja' ? 'doubt' : ''}">${fmt(r.freq)}</li>`).join('');
  const good = list.filter((r) => r.confidence !== 'baja').map((r) => r.freq).sort((a, b) => a - b);
  if (good.length < 2) { $('avg').textContent = 'Repetí varios golpes para comparar.'; return; }
  const m = good.length >> 1;
  const median = good.length % 2 ? good[m] : (good[m - 1] + good[m]) / 2;
  $('avg').textContent = `Valor típico (mediana de ${good.length}): ${fmt(median)} Hz · variación ${fmt(good.at(-1) - good[0])} Hz`;
}

const status = (msg) => { $('status').textContent = msg; };

/* ---------- Micrófono ---------- */
let mic = null;
let starting = false;
let session = 0; // invalida arranques pendientes cuando se sale de la pantalla

async function startMic() {
  if (mic || starting) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    status('El navegador bloquea el micrófono. Abrí la app desde una dirección https:// en Chrome.');
    return;
  }
  starting = true;
  const mine = ++session;
  status('Pidiendo permiso para usar el micrófono…');
  let stream, ctx;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('recorder-worklet.js');
    await ctx.resume();
    if (mine !== session) throw new DOMException('cancelado', 'AbortError');

    const detector = new HitDetector(ctx.sampleRate, {
      minLevel: SENSITIVITY[state.sensitivity],
      onStart: () => status('Golpe detectado, analizando…'),
      onHit: handleHit,
      onLevel: (level) => {
        const db = 20 * Math.log10(level + 1e-6);
        $('level').style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 60) / 60))})`;
      },
    });
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'recorder');
    node.port.onmessage = (e) => detector.push(e.data);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(ctx.destination);
    mic = { stream, ctx, node, detector };
    stream.getAudioTracks()[0].onended = () => { stopMic(); status('El micrófono se desconectó. Activalo de nuevo.'); };

    $('mic').textContent = 'Detener micrófono';
    $('mic').classList.add('on');
    status('Escuchando el ambiente…');
    setTimeout(() => { if (mic?.node === node && !reading) status('Listo. Golpeá el centro del parche.'); }, 900);
    renderReading();
    keepAwake();
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close();
    if (err.name === 'AbortError') return;
    status(err.name === 'NotAllowedError'
      ? 'Permiso denegado. Tocá el icono junto a la dirección › Permisos › Micrófono › Permitir, y volvé a intentar.'
      : err.name === 'NotFoundError' ? 'No se encontró ningún micrófono.'
      : err.name === 'NotReadableError' ? 'El micrófono está ocupado por otra app. Cerrala y reintentá.'
      : `No se pudo iniciar el micrófono (${err.name}).`);
  } finally {
    starting = false;
  }
}

function stopMic() {
  session++;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  if (!mic) return;
  mic.node.port.onmessage = null;
  mic.stream.getTracks().forEach((t) => t.stop());
  mic.ctx.close();
  mic = null;
  $('mic').textContent = 'Activar micrófono';
  $('mic').classList.remove('on');
  $('level').style.transform = 'scaleX(0)';
  status('');
  renderReading();
}

let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }
}

function handleHit({ hit, noise, clipped }) {
  const r = analyzeHit(hit, noise, mic.ctx.sampleRate, { target: target(), guided: state.guided });
  if (!r.ok) {
    status(r.reason === 'short' ? 'Sonido demasiado corto. Golpeá y dejá sonar.' : 'No se distinguió una nota sobre el ruido. Acercá el celular o golpeá más fuerte.');
    return;
  }
  reading = r;
  const list = (history[histKey()] ||= []);
  list.push(r);
  if (list.length > 5) list.shift();
  renderReading();
  renderHistory();

  const msgs = [];
  if (r.outOfRange) msgs.push('No hay una nota clara cerca del objetivo; se muestra la encontrada fuera del rango.');
  if (r.lowerPeak) msgs.push(`Hay otro pico más grave en ${fmt(r.lowerPeak)} Hz${state.guided ? '; desactivá la búsqueda guiada para medirlo' : ''}.`);
  if (clipped) msgs.push('El audio saturó: alejá un poco el celular.');
  status(msgs.join(' ') || `Lectura con confianza ${r.confidence}. Podés volver a golpear.`);
}

/* ---------- Navegación ---------- */
function route() {
  const [page, id] = location.hash.slice(1).split('/');
  const drum = page === 'afinar' && DRUMS.find((d) => d.id === id);
  const view = drum ? 'tuner' : page === 'ajustes' ? 'settings' : page === 'ayuda' ? 'help' : 'home';
  if (view !== 'tuner' || drum !== current) { stopMic(); reading = null; }
  if (drum) current = drum;
  for (const v of ['home', 'tuner', 'settings', 'help']) $(v).hidden = v !== view;
  $('back').hidden = view === 'home';
  $('helpbtn').hidden = view === 'help';
  if (view === 'home') renderHome();
  if (view === 'settings') { renderEditor(); bindEditor(); $('savestate').textContent = ''; }
  if (view === 'tuner') { status(''); renderTuner(); }
  window.scrollTo(0, 0);
}

function bindEditor() {
  $('editor').querySelectorAll('input').forEach((i) => {
    const { drum, head } = i.dataset;
    bindHzInput(i, () => state.targets[drum][head], (v) => { state.targets[drum][head] = v; });
  });
}

function setTarget(v) {
  state.targets[current.id][state.head] = v;
  save();
  renderTuner();
}

$('kit').addEventListener('click', (e) => {
  const b = e.target.closest('.drum');
  if (b) location.hash = `afinar/${b.dataset.id}`;
});
$('gosettings').onclick = () => { location.hash = 'ajustes'; };
$('helpbtn').onclick = () => { location.hash = 'ayuda'; };
$('back').onclick = () => { location.hash = ''; };
$('mic').onclick = () => (mic ? stopMic() : startMic());
$('heads').addEventListener('click', (e) => {
  const head = e.target.dataset.head;
  if (!head || head === state.head) return;
  state.head = head;
  reading = null;
  save();
  renderTuner();
});
document.querySelectorAll('.stepper button').forEach((b) => {
  b.onclick = () => setTarget(Math.min(MAX_HZ, Math.max(MIN_HZ, Math.round((target() + Number(b.dataset.step)) * 10) / 10)));
});
bindHzInput($('t-target'), target, (v) => { state.targets[current.id][state.head] = v; renderTuner(); });
$('guided').onchange = (e) => { state.guided = e.target.checked; save(); renderTuner(); };
$('clearhist').onclick = () => { delete history[histKey()]; reading = null; renderTuner(); };
$('tol').onchange = (e) => { state.tolerance = Number(e.target.value); save(); };
$('sens').onchange = (e) => { state.sensitivity = e.target.value; save(); };
$('reset').onclick = () => $('confirm').showModal();
$('c-no').onclick = () => $('confirm').close();
$('c-yes').onclick = () => {
  state = factory();
  save();
  renderEditor();
  bindEditor();
  $('confirm').close();
  $('savestate').textContent = 'Valores de fábrica restaurados.';
};

window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopMic(); });
route();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
