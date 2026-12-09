// Motor de análisis de DRUM TUNER PRO. Sin dependencias ni acceso al DOM (se puede probar en Node).

const FMIN = 30;
const FMAX_FUND = 600;
const FFT_SIZE = 32768;

/** Reduce la frecuencia de muestreo a ~6 kHz con un filtro paso bajo FIR. */
export function decimate(x, sampleRate) {
  const factor = Math.max(1, Math.floor(sampleRate / 6000));
  const taps = 16 * factor + 1;
  const mid = (taps - 1) / 2;
  const fc = 1500 / sampleRate;
  const h = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const n = i - mid;
    const sinc = n === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * n) / (Math.PI * n);
    h[i] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)));
    sum += h[i];
  }
  const out = new Float64Array(Math.floor(x.length / factor));
  for (let j = 0; j < out.length; j++) {
    const c = j * factor;
    let acc = 0;
    for (let i = 0; i < taps; i++) {
      const k = c + i - mid;
      if (k >= 0 && k < x.length) acc += h[i] * x[k];
    }
    out[j] = acc / sum;
  }
  return { data: out, rate: sampleRate / factor };
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Ventana asimétrica: entrada corta (10 %) y salida larga (40 %), apta para señales que decaen. */
function makeWindow(n) {
  const w = new Float64Array(n);
  const a = Math.max(1, Math.floor(n * 0.1));
  const r = Math.max(1, Math.floor(n * 0.4));
  for (let i = 0; i < n; i++) {
    if (i < a) w[i] = 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
    else if (i >= n - r) w[i] = 0.5 - 0.5 * Math.cos((Math.PI * (n - 1 - i)) / r);
    else w[i] = 1;
  }
  return w;
}

function spectrum(seg, win) {
  const re = new Float64Array(FFT_SIZE), im = new Float64Array(FFT_SIZE);
  let mean = 0;
  for (let i = 0; i < seg.length; i++) mean += seg[i];
  mean /= seg.length || 1;
  for (let i = 0; i < seg.length; i++) re[i] = (seg[i] - mean) * win[i];
  fft(re, im);
  const mag = new Float64Array(FFT_SIZE / 2);
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

function rms(x, from, to) {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

/** Espectro del ruido de fondo (anterior al golpe) medido con la misma ventana. */
function noiseSpectrum(noise, n, win) {
  const out = new Float64Array(FFT_SIZE / 2);
  if (!noise || noise.length < 256) return out;
  if (noise.length < n) {
    const w = makeWindow(noise.length);
    const m = spectrum(noise, w);
    const scale = win.reduce((a, b) => a + b, 0) / w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < out.length; i++) out[i] = m[i] * scale;
    return out;
  }
  const starts = [...new Set([0, Math.floor((noise.length - n) / 2), noise.length - n])];
  for (const s of starts) {
    const m = spectrum(noise.subarray(s, s + n), win);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], m[i]);
  }
  return out;
}

/**
 * Analiza un golpe.
 * @param hit    muestras desde el inicio del golpe
 * @param noise  muestras de silencio previas (ruido ambiente)
 * @param opts   { target: Hz, guided: boolean }
 */
export function analyzeHit(hit, noise, sampleRate, opts = {}) {
  const { target = 0, guided = true } = opts;
  const d = decimate(hit, sampleRate);
  const x = d.data, rate = d.rate;
  const nz = noise && noise.length ? decimate(noise, sampleRate).data : new Float64Array(0);

  // Se saltea el ataque (40 ms): es ruidoso y la nota todavía está bajando.
  const start = Math.floor(rate * 0.04);
  const block = Math.floor(rate * 0.02);
  let peakRms = 0;
  for (let i = 0; i + block <= x.length; i += block) peakRms = Math.max(peakRms, rms(x, i, i + block));
  const noiseRms = nz.length ? rms(nz, 0, nz.length) : 0;
  const floor = Math.max(peakRms * 0.03, noiseRms * 1.5);
  let end = start;
  while (end + block <= x.length && rms(x, end, end + block) > floor) end += block;
  const minLen = Math.floor(rate * 0.2);
  const maxLen = Math.floor(rate * 1.0);
  const n = Math.min(maxLen, Math.max(minLen, end - start), x.length - start);
  if (n < Math.floor(rate * 0.12)) return { ok: false, reason: 'short' };

  const win = makeWindow(n);
  const mag = spectrum(x.subarray(start, start + n), win);
  const nmag = noiseSpectrum(nz, n, win);
  const binHz = rate / FFT_SIZE;
  const bin = (f) => Math.round(f / binHz);

  const clean = new Float64Array(mag.length);
  const noiseAt = new Float64Array(mag.length);
  const spread = bin(2);
  for (let i = bin(FMIN) - 2; i <= bin(1200); i++) {
    let m = 0;
    for (let k = Math.max(0, i - spread); k <= i + spread; k++) m = Math.max(m, nmag[k]);
    noiseAt[i] = m;
    clean[i] = Math.sqrt(Math.max(0, mag[i] * mag[i] - m * m));
  }

  let globalMax = 0;
  for (let i = bin(FMIN); i <= bin(1200); i++) globalMax = Math.max(globalMax, clean[i]);
  if (globalMax <= 0) return { ok: false, reason: 'noise' };

  // Picos: máximos dentro de ±1,5/T Hz, destacados sobre el ruido y sobre el entorno.
  const radius = Math.max(2, bin(Math.max(3, (1.5 * rate) / n)));
  const peaks = [];
  for (let i = bin(FMIN); i <= bin(FMAX_FUND); i++) {
    const v = clean[i];
    if (v < globalMax * 0.12 || mag[i] < noiseAt[i] * 2.5) continue;
    let isMax = true;
    for (let k = i - radius; k <= i + radius; k++) {
      if (k >= 0 && (mag[k] > mag[i] || (mag[k] === mag[i] && k < i))) { isMax = false; break; }
    }
    if (!isMax) continue;
    const a = Math.log(mag[i - 1] + 1e-20), b = Math.log(mag[i] + 1e-20), c = Math.log(mag[i + 1] + 1e-20);
    const den = a - 2 * b + c;
    const delta = den ? (0.5 * (a - c)) / den : 0;
    peaks.push({ freq: (i + delta) * binHz, amp: v, snr: mag[i] / (noiseAt[i] + globalMax * 1e-3) });
  }
  if (!peaks.length) return { ok: false, reason: 'noise' };

  const useRange = guided && target > 0;
  const lo = useRange ? target * 0.65 : FMIN;
  const hi = useRange ? target * 1.55 : FMAX_FUND;
  const inRange = peaks.filter((p) => p.freq >= lo && p.freq <= hi);
  const pool = inRange.length ? inRange : peaks;
  const poolMax = Math.max(...pool.map((p) => p.amp));
  const chosen = pool.find((p) => p.amp >= poolMax * (inRange.length ? 0.25 : 0.15));

  // Aviso si hay un pico grave importante por debajo del elegido (posible fundamental real).
  const lower = peaks.find((p) => p.freq < chosen.freq * 0.9 && p.amp >= chosen.amp * 0.35);
  const rel = chosen.amp / globalMax;
  let confidence = rel >= 0.5 && chosen.snr >= 8 ? 'alta' : rel >= 0.25 && chosen.snr >= 4 ? 'media' : 'baja';
  if (lower || !inRange.length) confidence = 'baja';

  return {
    ok: true,
    freq: chosen.freq,
    confidence,
    outOfRange: !inRange.length,
    lowerPeak: lower ? lower.freq : null,
    peaks: peaks.slice(0, 6),
    duration: n / rate,
  };
}

export const SENSITIVITY = { alta: 0.006, normal: 0.015, baja: 0.045 };

/** Detecta golpes en un flujo de audio y entrega { hit, noise, clipped }. */
export class HitDetector {
  constructor(sampleRate, { minLevel = SENSITIVITY.normal, onStart, onHit, onLevel } = {}) {
    this.sr = sampleRate;
    this.minLevel = minLevel;
    this.onStart = onStart;
    this.onHit = onHit;
    this.onLevel = onLevel;
    this.blockSize = Math.round(sampleRate * 0.01);
    this.block = new Float32Array(this.blockSize);
    this.fill = 0;
    this.floor = null;
    this.blocks = 0;
    this.recent = [];
    this.quiet = [];   // bloques de silencio (perfil de ruido, hasta 1,2 s)
    this.pre = [];     // últimos 20 ms, para no perder el ataque
    this.capture = null;
    this.hold = 0;
  }

  push(samples) {
    for (let i = 0; i < samples.length; i++) {
      this.block[this.fill++] = samples[i];
      if (this.fill === this.blockSize) {
        this._process(this.block.slice());
        this.fill = 0;
      }
    }
  }

  _process(b) {
    let peak = 0;
    for (let i = 0; i < b.length; i++) peak = Math.max(peak, Math.abs(b[i]));
    const level = rms(b, 0, b.length);
    this.blocks++;
    this.onLevel?.(level, peak);
    if (this.floor === null) this.floor = level;

    const prev = this.recent.length ? this.recent.reduce((a, v) => a + v, 0) / this.recent.length : level;
    this.recent.push(level);
    if (this.recent.length > 5) this.recent.shift();

    const threshold = Math.max(this.minLevel, this.floor * 4);
    const onset = this.blocks > 40 && level > threshold && level > prev * 2.2;
    const c = this.capture;

    if (c) {
      // Un segundo golpe cierra la captura anterior.
      if (onset && c.blocks.length > 20 && level > c.max * 0.5) { this._finish(); this.hold = 0; this._begin(b, peak, level); return; }
      c.blocks.push(b);
      c.max = Math.max(c.max, level);
      c.clipped = c.clipped || peak >= 0.98;
      c.low = level < Math.max(this.floor * 1.5, c.max * 0.02) ? c.low + 1 : 0;
      if (c.blocks.length >= 110 || (c.blocks.length >= 40 && c.low >= 10)) this._finish();
    } else if (onset && this.hold === 0) {
      this._begin(b, peak, level);
    } else {
      if (this.hold > 0) this.hold--;
      // Piso de ruido: baja rápido y sube lento.
      this.floor = level < this.floor ? this.floor * 0.9 + level * 0.1 : Math.min(level, this.floor * 1.01 + 1e-6);
      if (level < Math.max(this.floor * 2.5, 0.002) && this.hold === 0) {
        this.quiet.push(b);
        if (this.quiet.length > 120) this.quiet.shift();
      }
    }
    this.pre.push(b);
    if (this.pre.length > 2) this.pre.shift();
  }

  _begin(b, peak, level) {
    this.capture = { blocks: [b], max: level, low: 0, clipped: peak >= 0.98, noise: concat(this.quiet) };
    this.onStart?.();
  }

  _finish() {
    const c = this.capture;
    this.capture = null;
    this.hold = 15;
    this.onHit?.({ hit: concat(c.blocks), noise: c.noise, clipped: c.clipped });
  }
}

function concat(blocks) {
  const len = blocks.reduce((a, b) => a + b.length, 0);
  const out = new Float32Array(len);
  let o = 0;
  for (const b of blocks) { out.set(b, o); o += b.length; }
  return out;
}
