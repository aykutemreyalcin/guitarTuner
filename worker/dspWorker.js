// DSP Worker: MPM + YIN + HSS(Goertzel) + band prior (B3/E4 fix)

let SR = 48000;
let A4 = 440;

const MAX_WIN = 8192;
const MIN_WIN = 2048;
const HOP = 128;
const RMS_GATE = 0.007;
const ANALYSE_STEP = 256;
const MIN_LEVEL = 0.001;

const NOISE_ALPHA = 0.9;
const NOISE_MARGIN = 2.1;
const NOISE_MARGIN_LOCK = 1.3;
const NOISE_DECAY = 0.996;

const MIN_HARMONICITY = 0.55;
const FALLBACK_HARMONICITY = 0.48;

const PRE_EMPHASIS = 0.88;

const LOCK_CENTS = 12;
const LOCK_THRESHOLD = 3.0;
const LOCK_DECAY = 0.82;
const LOCK_RELEASE_FRAMES = 28;

// --- HSS ayarları ---
const HSS_HARMONICS = 6;      // 1..6
const HSS_WEIGHT_P = 1.0;     // w_k = 1 / k^p
const HSS_CANDS = [0.5, 1.0, 2.0]; // f/2, f, 2f
const HSS_MINF = 70, HSS_MAXF = 1400;
const BAND_BONUS = 1.25;      // band içi puan çarpanı
const BAND_PENALTY = 0.65;    // band dışı belirgin farkta çarpan
const BAND_SOFT = 0.15;       // merkeze göre ±% band genişletme

// Tel bandı (Hz) - UI'dan config ile gelebilir: [fmin, fmax]
let targetBand = null;

// Ring buffer
const CAP = 16384;
const ring = new Float32Array(CAP);
let wptr = 0;
let available = 0;
let sinceAnalyse = 0;

// Stabilization
const lastFreqs = [];
const MEDIAN_N = 5;
let lastDetectedFreq = null;
let lastStableFreq = null;

let lastState = '';
let noiseFloor = 0.0025;
let prevSample = 0;
let lockFreq = null;
let lockStrength = 0;
let lockFrames = 0;

function pushSamples(arr) {
  const N = arr.length;
  for (let i = 0; i < N; i++) {
    ring[wptr] = arr[i];
    wptr = (wptr + 1) % CAP;
  }
  available = Math.min(CAP, available + N);
  sinceAnalyse = Math.min(ANALYSE_STEP * 8, sinceAnalyse + N);
}

function fetchWindow(win) {
  const out = new Float32Array(win);
  let idx = (wptr - win + CAP) % CAP;
  for (let i = 0; i < win; i++) {
    out[i] = ring[idx];
    idx = (idx + 1) % CAP;
  }
  return out;
}

function removeDc(input) {
  let sum = 0;
  for (let i = 0; i < input.length; i++) sum += input[i];
  const mean = sum / input.length;
  for (let i = 0; i < input.length; i++) input[i] -= mean;
  return input;
}

function preEmphasisFn(input) {
  for (let i = 0; i < input.length; i++) {
    const current = input[i];
    input[i] = current - PRE_EMPHASIS * prevSample;
    prevSample = current;
  }
  return input;
}

function applyHann(input) {
  const N = input.length;
  const k = Math.PI * 2 / (N - 1);
  for (let n = 0; n < N; n++) {
    const w = 0.5 * (1 - Math.cos(k * n));
    input[n] *= w;
  }
  return input;
}

function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}

function preferredWindowForLow(freq) {
  if (freq < 110) return 8192;
  if (freq < 200) return 4096;
  if (freq < 400) return 4096; // B3/E4 yararı
  return 2048;
}

function selectWindow() {
  const seed = lastStableFreq || lastDetectedFreq || 110;
  const win = preferredWindowForLow(seed);
  return Math.min(MAX_WIN, Math.max(MIN_WIN, win));
}

function clearHistory(shouldRelease = true) {
  lastFreqs.length = 0;
  lastDetectedFreq = null;
  lastStableFreq = null;
  if (shouldRelease) releaseLock();
}

function emit(payload) {
  if (payload && typeof payload.state === 'string') lastState = payload.state;
  postMessage({ type: 'pitch', payload });
}

function releaseLock() {
  lockFreq = null;
  lockStrength = 0;
  lockFrames = 0;
}

// ------------------ Pitch: MPM + düzeltmeler ------------------
function mpmPitch(buf) {
  const N = buf.length;
  const tauMin = Math.max(2, Math.floor(SR / 1319.0));
  const tauMax = Math.min(Math.floor(SR / 82.0), N - 2);
  const nsdf = new Float32Array(tauMax + 1);

  const P = new Float32Array(N + 1);
  for (let i = 0; i < N; i++) P[i + 1] = P[i] + buf[i] * buf[i];

  let bestTau = -1;
  let bestVal = -1;

  const approxFreqForWindow = SR / ((tauMin + tauMax) * 0.5);
  const inMidBand = approxFreqForWindow >= 200 && approxFreqForWindow <= 400;
  const minPeak = inMidBand ? 0.48 : 0.6;

  for (let tau = tauMin; tau <= tauMax; tau++) {
    const M = N - tau;
    let ac = 0;
    for (let i = 0; i < M; i++) ac += buf[i] * buf[i + tau];
    const e1 = P[M] - P[0];
    const e2 = P[M + tau] - P[tau];
    const denom = e1 + e2;
    const v = denom > 0 ? (2 * ac) / denom : 0;
    nsdf[tau] = v;
    if (v > minPeak && v > bestVal) { bestVal = v; bestTau = tau; }
  }
  if (bestTau < 0) return null;

  const l = nsdf[bestTau - 1] || 0;
  const c = nsdf[bestTau];
  const r = nsdf[bestTau + 1] || 0;
  const denom0 = (l - 2 * c + r);
  let pTau = bestTau;
  if (denom0 !== 0) {
    const delta = 0.5 * (l - r) / denom0;
    pTau = bestTau + delta;
  }

  let freq = SR / pTau;
  let harmonicity = c;

  const tau2 = bestTau * 2;
  if (freq < 200 && tau2 - 1 >= tauMin && tau2 + 1 <= tauMax) {
    const v2 = nsdf[tau2] || 0;
    if (v2 >= harmonicity - 0.05) {
      const l2 = nsdf[tau2 - 1] || 0;
      const r2 = nsdf[tau2 + 1] || 0;
      const denom2 = l2 - 2 * v2 + r2;
      let refined = tau2;
      if (denom2 !== 0) refined = tau2 + 0.5 * (l2 - r2) / denom2;
      freq = SR / refined; harmonicity = v2;
    }
  }
  const tauHalf = Math.round(bestTau / 2);
  if (freq > 200 && tauHalf > tauMin && tauHalf + 1 <= tauMax) {
    const vHalf = nsdf[tauHalf] || 0;
    if (vHalf > harmonicity + 0.2) {
      const lH = nsdf[tauHalf - 1] || 0;
      const rH = nsdf[tauHalf + 1] || 0;
      const denomH = lH - 2 * vHalf + rH;
      let refined = tauHalf;
      if (denomH !== 0) refined = tauHalf + 0.5 * (lH - rH) / denomH;
      freq = SR / refined; harmonicity = vHalf;
    }
  }
  const tau3 = bestTau * 3;
  if (freq < 180 && tau3 - 1 <= tauMax) {
    const v3 = nsdf[tau3] || 0;
    if (v3 >= harmonicity - 0.1) {
      const l3 = nsdf[tau3 - 1] || 0;
      const r3 = nsdf[tau3 + 1] || 0;
      const denom3 = l3 - 2 * v3 + r3;
      let refined = tau3;
      if (denom3 !== 0) refined = tau3 + 0.5 * (l3 - r3) / denom3;
      const f3 = SR / refined;
      if (f3 >= 80 && f3 <= 350) { freq = f3; harmonicity = v3; }
    }
  }

  return { freq, harmonicity };
}

function yinFallback(buf) {
  const N = buf.length;
  const tauMin = Math.max(2, Math.floor(SR / 1319.0));
  const tauMax = Math.min(Math.floor(SR / 82.0), N - 2);
  const diff = new Float32Array(tauMax + 1);
  const cmndf = new Float32Array(tauMax + 1);

  for (let tau = tauMin; tau <= tauMax; tau++) {
    let d = 0;
    for (let i = 0; i < N - tau; i++) {
      const v = buf[i] - buf[i + tau];
      d += v * v;
    }
    diff[tau] = d;
  }
  let running = 0;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    running += diff[tau];
    cmndf[tau] = diff[tau] * tau / (running || 1);
  }

  let bestTau = -1;
  let bestVal = Infinity;
  const TH = 0.15;
  for (let t = tauMin + 1; t < tauMax - 1; t++) {
    const v = cmndf[t];
    if (v < TH && v <= cmndf[t - 1] && v <= cmndf[t + 1]) {
      if (v < bestVal) { bestVal = v; bestTau = t; }
    }
  }
  if (bestTau < 0) return null;

  const l = cmndf[bestTau - 1], c = cmndf[bestTau], r = cmndf[bestTau + 1];
  const denom = (l + r - 2 * c);
  let pTau = bestTau;
  if (denom !== 0) pTau = bestTau + 0.5 * (l - r) / denom;

  return { freq: SR / pTau, harmonicity: 1 - c };
}

// ------------------ Goertzel tabanlı Harmonic Summation ------------------
function goertzelPower(buf, freq) {
  if (freq <= 0) return 0;
  const N = buf.length;
  const w = 2 * Math.PI * freq / SR;
  const cosw = Math.cos(w), sinw = Math.sin(w);
  let s0 = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < N; i++) {
    s0 = buf[i] + 2 * cosw * s1 - s2;
    s2 = s1; s1 = s0;
  }
  // Enerji ~ s1^2 + s2^2 - 2*cos(w)*s1*s2
  return s1 * s1 + s2 * s2 - 2 * cosw * s1 * s2;
}

function harmonicScore(buf, f0) {
  if (!(f0 > HSS_MINF && f0 < HSS_MAXF)) return -Infinity;
  let score = 0;
  for (let k = 1; k <= HSS_HARMONICS; k++) {
    const fk = f0 * k;
    if (fk >= SR * 0.45) break;
    const wk = 1 / Math.pow(k, HSS_WEIGHT_P);
    score += wk * goertzelPower(buf, fk);
  }
  // Band önceliği
  if (targetBand && targetBand.length === 2) {
    const [fmin, fmax] = targetBand;
    const fmid = 0.5 * (fmin + fmax);
    const tol = (fmax - fmin) * 0.5;
    if (f0 >= fmin && f0 <= fmax) {
      score *= BAND_BONUS;
    } else {
      // merkeze normalize uzaklık
      const rel = Math.abs(f0 - fmid) / (tol || 1);
      if (rel > (1 + BAND_SOFT)) score *= BAND_PENALTY;
    }
  }
  return score;
}

// MPM/YIN adayını HSS ile doğrula/oktav düzelt
function refineWithHSS(buf, f) {
  const cands = [];
  for (const m of HSS_CANDS) {
    const cf = f * m;
    if (cf > HSS_MINF && cf < HSS_MAXF) cands.push(cf);
  }
  // benzersizleştir
  const uniq = [];
  for (const x of cands) if (!uniq.some(y => Math.abs(1200 * Math.log2(y / x)) < 10)) uniq.push(x);
  let bestF = f, bestS = -Infinity;
  for (const cf of uniq) {
    const s = harmonicScore(buf, cf);
    if (s > bestS) { bestS = s; bestF = cf; }
  }
  return bestF;
}

// ------------------ Akış ------------------
function median(arr) {
  const a = arr.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : 0.5 * (a[m - 1] + a[m]);
}

function analyseIfReady() {
  if (available < MIN_WIN) return;
  if (sinceAnalyse < ANALYSE_STEP) return;

  const win = selectWindow();
  if (available < win) return;
  sinceAnalyse = 0;

  const frame = fetchWindow(win);
  const level = rms(frame);

  if (level < noiseFloor * 4) {
    noiseFloor = Math.max(MIN_LEVEL, noiseFloor * NOISE_ALPHA + level * (1 - NOISE_ALPHA));
  } else {
    noiseFloor = Math.max(MIN_LEVEL, noiseFloor * NOISE_DECAY);
  }

  const normalized = level / (noiseFloor + 1e-6);
  const lockActive = lockStrength >= (LOCK_THRESHOLD * 0.6);

  const isSilent = level < MIN_LEVEL || level < RMS_GATE;
  if (isSilent) {
    if (lastState !== 'Dinleme (düşük seviye)') emit({ freq: null, state: 'Dinleme (düşük seviye)' });
    clearHistory();
    return;
  }

  const margin = lockActive ? NOISE_MARGIN_LOCK : NOISE_MARGIN;
  if (normalized < margin) {
    lockStrength *= LOCK_DECAY;
    lockFrames += 1;
    if (lockFrames > LOCK_RELEASE_FRAMES) releaseLock();
    if (lastState !== 'Gürültü (dinleniyor)') emit({ freq: null, state: 'Gürültü (dinleniyor)' });
    clearHistory(false);
    return;
  }

  removeDc(frame);
  preEmphasisFn(frame);
  applyHann(frame);

  let est = mpmPitch(frame);
  if (!est || !isFinite(est.freq) || est.freq < 50 || est.freq > 2000) {
    est = yinFallback(frame);
  }
  if (!est) { if (lastState !== 'Kararsız') emit({ freq: null, state: 'Kararsız' }); return; }

  // --- HSS ile doğrulama & oktav düzeltme ---
  const refinedF = refineWithHSS(frame, est.freq);

  // Harmonicity eşiği (MPM/YIN ölçüsü) düşükse yine de HSS’e çok güvenirsek sallanma olabilir;
  // burada yalnızca “çok düşük” durumda gürültüye düş.
  const harm = est.harmonicity || 0;
  if (harm < FALLBACK_HARMONICITY * 0.9 && !lockActive) {
    lockStrength *= LOCK_DECAY;
    lockFrames += 1;
    if (lockFrames > LOCK_RELEASE_FRAMES) releaseLock();
    if (lastState !== 'Gürültü (dinleniyor)') emit({ freq: null, state: 'Gürültü (dinleniyor)' });
    clearHistory(false);
    return;
  }

  lastDetectedFreq = refinedF;
  lastFreqs.push(refinedF);
  if (lastFreqs.length > MEDIAN_N) lastFreqs.shift();
  const med = median(lastFreqs);
  const diffCents = med > 0 ? 1200 * Math.log2(refinedF / med) : Infinity;
  const stable = lastFreqs.length >= 3 && Math.abs(diffCents) < 1.5;
  if (stable) lastStableFreq = med;

  const diffToLock = lockFreq ? 1200 * Math.log2(refinedF / lockFreq) : null;
  if (stable) {
    lockFreq = lockFreq ? (lockFreq * 0.6 + med * 0.4) : med;
    lockStrength = Math.min(LOCK_THRESHOLD + 1, lockStrength + 0.9); // atağa daha yavaş yüksel
    lockFrames = 0;
  } else if (diffToLock != null && Math.abs(diffToLock) < LOCK_CENTS) {
    lockFreq = lockFreq ? (lockFreq * 0.75 + refinedF * 0.25) : refinedF;
    lockStrength = Math.min(LOCK_THRESHOLD + 1, lockStrength + 0.5);
    lockFrames = 0;
  } else {
    lockStrength *= LOCK_DECAY;
    lockFrames += 1;
    if (lockFrames > LOCK_RELEASE_FRAMES || lockStrength < 0.5) releaseLock();
  }

  const lockActiveNow = lockStrength >= LOCK_THRESHOLD && lockFreq;
  const noisy = harm < MIN_HARMONICITY;
  const effectiveStable = stable || lockActiveNow;
  if (noisy && !effectiveStable) {
    emit({ freq: null, state: 'Kararsız (gürültü)' });
    return;
  }

  const outputFreq = lockActiveNow ? lockFreq : med;
  const state = effectiveStable ? 'Stabil' : 'Analiz ediliyor';
  emit({ freq: outputFreq, harmonicity: harm, stable: effectiveStable, locked: !!lockActiveNow, state });
}

onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    SR = msg.sampleRate || SR;
    A4 = msg.a4 || A4;
  } else if (msg.type === 'config') {
    if (msg.a4) A4 = msg.a4;
    if (Array.isArray(msg.band) && msg.band.length === 2) {
      targetBand = [Number(msg.band[0]) || 0, Number(msg.band[1]) || 0];
    } else if (msg.band === null) {
      targetBand = null;
    }
  } else if (msg.type === 'audio') {
    const samples = msg.samples instanceof Float32Array ? msg.samples : new Float32Array(msg.samples);
    pushSamples(samples);
    analyseIfReady();
  }
};