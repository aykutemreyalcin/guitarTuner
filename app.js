const API = 'http://localhost:8080/api/tunings/standard';

const statusEl = document.getElementById('status');
const listEl = document.getElementById('notes');
const loadBtn = document.getElementById('loadStandard');

function setStatus(text) {
  statusEl.textContent = text || '';
}

function renderNotes(notes) {
  listEl.innerHTML = '';
  for (const n of notes) {
    const li = document.createElement('li');
    li.textContent = `Tel ${n.string}: ${n.note} — ${n.frequency} Hz`;
    listEl.appendChild(li);
  }
}

async function loadStandard() {
  try {
    setStatus('Yükleniyor...');
    const res = await fetch(API);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderNotes(data.notes || []);
    setStatus('Standart akort yüklendi.');
  } catch (err) {
    console.error(err);
    setStatus('Veri alınamadı. Backend çalışıyor mu?');
  }
}

loadBtn.addEventListener('click', loadStandard);

