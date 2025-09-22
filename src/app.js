// Minimal tuner SPA: AudioWorklet -> Worker -> dark needle UI with auto/manual modes

const els = {
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  autoToggle: document.getElementById('autoToggle'),
  modeSwitch: document.getElementById('modeSwitch'),
  tuningSelect: document.getElementById('tuningSelect'),
  strings: document.getElementById('strings'),
  needle: document.getElementById('needle'),
  activeNote: document.getElementById('activeNote'),
  direction: document.getElementById('direction'),
  status: document.getElementById('status'),
  calib: document.getElementById('calib'),
  refToggle: document.getElementById('refToggle'),
  refVol: document.getElementById('refVol'),
};

const TUNINGS = {
  standard: {
    id: 'standard',
    name: 'Standard',
    strings: [
      { name: 'E4', midi: 64 },
      { name: 'B3', midi: 59 },
      { name: 'G3', midi: 55 },
      { name: 'D3', midi: 50 },
      { name: 'A2', midi: 45 },
      { name: 'E2', midi: 40 },
    ],
  },
  dropd: {
    id: 'dropd',
    name: 'Drop D',
    strings: [
      { name: 'E4', midi: 64 },
      { name: 'B3', midi: 59 },
      { name: 'G3', midi: 55 },
      { name: 'D3', midi: 50 },
      { name: 'A2', midi: 45 },
      { name: 'D2', midi: 38 },
    ],
  },
  dadgad: {
    id: 'dadgad',
    name: 'DADGAD',
    strings: [
      { name: 'D4', midi: 62 },
      { name: 'A3', midi: 57 },
      { name: 'G3', midi: 55 },
      { name: 'D3', midi: 50 },
      { name: 'A2', midi: 45 },
      { name: 'D2', midi: 38 },
    ],
  },
};

/// Audio state
let context = null;
let media = null;
let inputNode = null;
let worker = null;
let osc = null;
let gain = null;

let a4 = Number(localStorage.getItem('a4') || 440);
let autoMode = true;
let currentTuning = TUNINGS[els.tuningSelect.value] || TUNINGS.standard;
let activeStringIndex = null;
let displayCents = 0;
let lastTarget = null;

const stringElements = [];
const ON_TARGET_WINDOW = 3.6;

function midiToFreq(midi, a4Hz) {
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

function midiToName(midi) {
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const n = NAMES[midi % 12];
  const o = Math.floor(midi / 12) - 1;
  return `${n}${o}`;
}

function freqToMidi(freq, a4Hz) {
  return 69 + 12 * Math.log2(freq / a4Hz);
}

function formatHz(freq) {
  return `${freq.toFixed(2)} Hz`;
}

function adjustFrequencyForTarget(rawFreq, targetFreq) {
  if (!rawFreq || !Number.isFinite(rawFreq) || !targetFreq) return null;
  const options = [
    { freq: rawFreq, penalty: 0 },
    { freq: rawFreq * 2, penalty: 18 },
    { freq: rawFreq / 2, penalty: 18 },
  ];
  let best = null;
  for (const option of options) {
    if (!Number.isFinite(option.freq) || option.freq < 40 || option.freq > 2000) continue;
    const cents = 1200 * Math.log2(option.freq / targetFreq);
    const score = Math.abs(cents) + option.penalty;
    if (!best || score < best.score) {
      best = { freq: option.freq, cents, score };
    }
  }
  return best;
}

function setStatus(text) {
  if (els.status) els.status.textContent = text || '';
}

function setDirection(text, mode) {
  const dir = els.direction;
  dir.textContent = text;
  dir.className = 'direction';
  if (mode) dir.classList.add(mode);
}

function setActiveNote(text) {
  els.activeNote.textContent = text;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function highlightStrings() {
  stringElements.forEach((el, idx) => {
    if (!el) return;
    if (autoMode) {
      el.classList.toggle('active', idx === activeStringIndex);
    } else {
      el.classList.toggle('active', idx === activeStringIndex);
    }
  });
  els.strings.classList.toggle('disabled', autoMode);
}

function updateStringMetadata() {
  stringElements.length = 0;
  els.strings.innerHTML = '';

  currentTuning.strings.forEach((s, idx) => {
    const freq = midiToFreq(s.midi, a4);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'string';
    btn.dataset.note = s.name;
    btn.dataset.freq = formatHz(freq);
    btn.dataset.index = String(idx);

    const top = document.createElement('span');
    top.className = 'label top';
    top.textContent = s.name;
    btn.appendChild(top);

    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    btn.appendChild(arrow);

    const bottom = document.createElement('span');
    bottom.className = 'label bottom';
    bottom.textContent = formatHz(freq);
    btn.appendChild(bottom);

    btn.addEventListener('click', () => {
      if (autoMode) return;
      setActiveString(idx, { source: 'manual' });
    });

    els.strings.appendChild(btn);
    stringElements.push(btn);
  });

  highlightStrings();
}

function setActiveString(index, { source } = {}) {
  if (index == null || index < 0 || index >= currentTuning.strings.length) {
    activeStringIndex = null;
    highlightStrings();
    return;
  }
  if (activeStringIndex !== index) {
    activeStringIndex = index;
    displayCents = 0;
  }
  highlightStrings();
  const stringDef = currentTuning.strings[activeStringIndex];
  setActiveNote(stringDef.name);
  lastTarget = {
    index: activeStringIndex,
    midi: stringDef.midi,
    name: stringDef.name,
  };
}

function setMode(isAuto) {
  autoMode = isAuto;
  els.autoToggle.checked = isAuto;
  els.strings.classList.toggle('disabled', isAuto);
  if (els.modeSwitch) {
    els.modeSwitch.dataset.mode = isAuto ? 'auto' : 'manual';
  }
  if (isAuto) {
    setStatus('Auto mod');
  } else {
    setStatus('Manuel mod');
    if (activeStringIndex == null) setActiveString(0, { source: 'manual' });
  }
  highlightStrings();
}

function detectString(freq) {
  if (!freq || !Number.isFinite(freq)) return null;
  let best = null;
  currentTuning.strings.forEach((s, idx) => {
    const target = midiToFreq(s.midi, a4);
    const adj = adjustFrequencyForTarget(freq, target);
    if (!adj) return;
    if (best == null || adj.score < best.score) {
      best = { index: idx, cents: adj.cents, score: adj.score, target, string: s, freq: adj.freq };
    }
  });
  if (!best) return null;
  if (best.score > 260) return null; // too far away
  return best;
}

function updateNeedle(cents) {
  displayCents = displayCents * 0.78 + cents * 0.22;
  const clamped = clamp(displayCents, -50, 50);
  const maxOffset = 120; // px
  const offset = (clamped / 50) * maxOffset;
  els.needle.style.setProperty('--shift', `${offset}px`);
}

function relaxNeedle() {
  displayCents *= 0.9;
  const maxOffset = 120;
  const offset = (displayCents / 50) * maxOffset;
  els.needle.style.setProperty('--shift', `${offset}px`);
}

function renderPitch(payload) {
  if (!payload || payload.freq == null) {
    if (payload && payload.state) setStatus(payload.state);
    if (activeStringIndex == null) {
      setDirection('Tel seç', 'unstable');
      if (!lastTarget) setActiveNote('—');
    } else {
      setDirection('Dinleme...', 'unstable');
    }
    relaxNeedle();
    return;
  }

  const freq = payload.freq;
  const detection = detectString(freq);
  if (autoMode && detection && (payload.stable || detection.score < 18)) {
    setActiveString(detection.index, { source: 'auto' });
  }

  if (activeStringIndex == null) {
    const approxMidi = Math.round(freqToMidi(freq, a4));
    setActiveNote(midiToName(approxMidi));
    setDirection('Tel seç', 'unstable');
    relaxNeedle();
    return;
  }

  const stringDef = currentTuning.strings[activeStringIndex];
  const targetFreq = midiToFreq(stringDef.midi, a4);
  const adjusted = adjustFrequencyForTarget(freq, targetFreq);
  const cents = adjusted ? adjusted.cents : 1200 * Math.log2(freq / targetFreq);

  updateNeedle(cents);

  setActiveNote(stringDef.name);

  if (Math.abs(cents) < ON_TARGET_WINDOW && payload.stable) {
    setDirection('Tam ortada', 'good');
  } else if (cents > 0) {
    setDirection('Yüksek • Gevşet', 'high');
  } else {
    setDirection('Düşük • Sık', 'low');
  }

  if (payload.state) setStatus(payload.state);
}

async function start() {
  try {
    setStatus('Mikrofon izni isteniyor...');
    context = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    await context.audioWorklet.addModule('./audio/input-processor.js');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        noiseSuppression: false,
        echoCancellation: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });

    media = context.createMediaStreamSource(stream);
    inputNode = new AudioWorkletNode(context, 'input-processor');
    media.connect(inputNode);

    worker = new Worker('./worker/dspWorker.js', { type: 'module' });
    worker.postMessage({ type: 'init', sampleRate: context.sampleRate, a4 });

    inputNode.port.onmessage = (e) => {
      const frame = e.data;
      if (frame && frame.length) {
        worker.postMessage({ type: 'audio', samples: frame }, [frame.buffer]);
      }
    };

    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'pitch') {
        renderPitch(msg.payload);
      }
    };

    osc = context.createOscillator();
    gain = context.createGain();
    gain.gain.value = Number(els.refVol.value);
    osc.type = 'sine';
    osc.frequency.value = a4;
    osc.connect(gain).connect(context.destination);
    osc.start();
    updateRefTone();

    els.startBtn.disabled = true;
    els.stopBtn.disabled = false;
    setStatus('Dinleme...');
  } catch (err) {
    console.error(err);
    setStatus('Mikrofon başlatılamadı. İzin/HTTPS gerekli.');
  }
}

function stop() {
  try {
    if (media) media.disconnect();
    if (inputNode) inputNode.disconnect();
    if (worker) {
      worker.terminate();
      worker = null;
    }
    if (osc) {
      osc.stop();
      osc.disconnect();
      osc = null;
    }
    if (gain) {
      gain.disconnect();
      gain = null;
    }
    if (context) {
      context.close();
      context = null;
    }
  } finally {
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    setStatus('Durduruldu');
    setActiveNote('—');
    setDirection('Tel seç', 'unstable');
    activeStringIndex = autoMode ? null : activeStringIndex;
    displayCents = 0;
    els.needle.style.setProperty('--shift', '0px');
  }
}

function updateCalibration() {
  const next = Number(els.calib.value);
  if (!Number.isFinite(next) || next < 415 || next > 466) {
    els.calib.value = String(a4);
    return;
  }
  a4 = next;
  localStorage.setItem('a4', String(a4));
  if (worker) worker.postMessage({ type: 'config', a4 });
  if (osc) osc.frequency.value = a4;
  updateStringMetadata();
}

function updateRefTone() {
  if (!gain) return;
  const on = els.refToggle.checked;
  gain.gain.value = on ? Number(els.refVol.value) : 0;
}

function changeTuning(id) {
  currentTuning = TUNINGS[id] || TUNINGS.standard;
  activeStringIndex = autoMode ? null : 0;
  displayCents = 0;
  els.needle.style.setProperty('--shift', '0px');
  lastTarget = null;
  updateStringMetadata();
  if (!autoMode) setActiveString(activeStringIndex ?? 0, { source: 'manual' });
}

// Init UI
els.calib.value = String(a4);
updateStringMetadata();
setMode(true);
setActiveNote('—');
setDirection('Tel seç', 'unstable');

els.startBtn.addEventListener('click', start);
els.stopBtn.addEventListener('click', stop);
els.autoToggle.addEventListener('change', (e) => {
  const autoSelected = e.target.checked;
  setMode(autoSelected);
  if (autoMode) {
    activeStringIndex = null;
    lastTarget = null;
    setActiveNote('—');
    highlightStrings();
  }
});

els.tuningSelect.addEventListener('change', (e) => {
  changeTuning(e.target.value);
});

els.calib.addEventListener('change', updateCalibration);
els.refToggle.addEventListener('change', updateRefTone);
els.refVol.addEventListener('input', updateRefTone);

const isSecureContext = window.location.protocol === 'https:';
if ('serviceWorker' in navigator && isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
} else if ('serviceWorker' in navigator && !isSecureContext) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
}
