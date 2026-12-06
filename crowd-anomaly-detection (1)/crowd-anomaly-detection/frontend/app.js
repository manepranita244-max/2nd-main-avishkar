/* ============================================================
   SENTRY console — client logic
   Handles: file upload, websocket streaming, live telemetry,
   alert ticker, calibration progress, clock.
   ============================================================ */

const els = {
  fileDrop: document.getElementById('fileDrop'),
  fileInput: document.getElementById('fileInput'),
  fileDropText: document.getElementById('fileDropText'),
  liveSource: document.getElementById('liveSource'),
  modelSelect: document.getElementById('modelSelect'),
  confSlider: document.getElementById('confSlider'),
  confValue: document.getElementById('confValue'),
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  videoFrame: document.getElementById('videoFrame'),
  cctvPreview: document.getElementById('cctvPreview'),
  cameraPreview: document.getElementById('cameraPreview'),
  videoEmpty: document.getElementById('videoEmpty'),
  calibOverlay: document.getElementById('calibOverlay'),
  calibFill: document.getElementById('calibFill'),
  calibText: document.getElementById('calibText'),
  peopleCount: document.getElementById('peopleCount'),
  fpsValue: document.getElementById('fpsValue'),
  meterMag: document.getElementById('meterMag'),
  meterStd: document.getElementById('meterStd'),
  meterEnt: document.getElementById('meterEnt'),
  valMag: document.getElementById('valMag'),
  valStd: document.getElementById('valStd'),
  valEnt: document.getElementById('valEnt'),
  processingFps: document.getElementById('processingFps'),
  latencyValue: document.getElementById('latencyValue'),
  confidenceValue: document.getElementById('confidenceValue'),
  fastRatioValue: document.getElementById('fastRatioValue'),
  motionGraph: document.getElementById('motionGraph'),
  behaviorTimeline: document.getElementById('behaviorTimeline'),
  behaviorState: document.getElementById('behaviorState'),
  soundToggle: document.getElementById('soundToggle'),
  alertTicker: document.getElementById('alertTicker'),
  connStatus: document.getElementById('connStatus'),
  clock: document.getElementById('clock'),
  sessionLabel: document.getElementById('sessionLabel'),
};

let ws = null;
let uploadedSourcePath = null;
let calibTotalFrames = 60; // mirrors backend default; cosmetic only
let demoTimer = null;
let cameraStream = null;
let graphSamples = [];
let behaviorSamples = [];
let lastBeepAt = 0;
let audioContext = null;
let alertSoundEnabled = true;
const maxBehaviorSamples = 180;
const behaviorColors = {
  NORMAL: '#3DDC84',
  CALIBRATING: '#FFB020',
  PANIC: '#FF3B3B',
  FIGHTING: '#F06B72',
  RUNNING: '#FF9F43',
  UNUSUAL_MOTION: '#2FB7E0',
  THREAT: '#D76BFF',
};
const apiBase = (window.SENTRY_API_URL || window.location.origin).replace(/\/$/, '');

function apiUrl(path) {
  return `${apiBase}${path}`;
}

function websocketUrl(path) {
  const url = new URL(apiUrl(path));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

// ---------------- Clock ----------------
function tickClock() {
  const now = new Date();
  els.clock.textContent = now.toLocaleTimeString('en-GB');
}
setInterval(tickClock, 1000);
tickClock();
drawGraph();
window.addEventListener('resize', () => {
  drawGraph();
  drawBehaviorTimeline();
});

// ---------------- Confidence slider ----------------
els.confSlider.addEventListener('input', () => {
  els.confValue.textContent = parseFloat(els.confSlider.value).toFixed(2);
});

// ---------------- File upload ----------------
els.fileDrop.addEventListener('click', () => els.fileInput.click());
els.fileDrop.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.fileDrop.classList.add('dragover');
});
els.fileDrop.addEventListener('dragleave', () => els.fileDrop.classList.remove('dragover'));
els.fileDrop.addEventListener('drop', (e) => {
  e.preventDefault();
  els.fileDrop.classList.remove('dragover');
  if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});
els.fileInput.addEventListener('change', () => {
  if (els.fileInput.files.length) handleFile(els.fileInput.files[0]);
});

async function handleFile(file) {
  els.fileDropText.textContent = `Uploading "${file.name}"…`;
  const form = new FormData();
  form.append('file', file);
  try {
    const res = await fetch(apiUrl('/api/upload'), { method: 'POST', body: form });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    const data = await res.json();
    uploadedSourcePath = data.source;
    els.fileDropText.textContent = `✓ ${data.filename} ready`;
    els.liveSource.value = ''; // uploaded file takes priority
  } catch (err) {
    uploadedSourcePath = URL.createObjectURL(file);
    els.fileDropText.textContent = `${file.name} ready for browser preview`;
    console.error(err);
  }
}

// ---------------- Start / Stop ----------------
els.startBtn.addEventListener('click', startMonitoring);
els.stopBtn.addEventListener('click', stopMonitoring);
els.soundToggle.addEventListener('click', toggleAlertSound);

function startMonitoring() {
  unlockAlertAudio();
  const liveVal = els.liveSource.value.trim();
  const source = liveVal !== '' ? liveVal : (uploadedSourcePath || '0');

  resetUI();
  setConnState('connecting');
  els.startBtn.disabled = true;

  ws = new WebSocket(websocketUrl('/ws/stream'));

  ws.onopen = () => {
    ws.send(JSON.stringify({
      source: source,
      model: els.modelSelect.value,
      conf: parseFloat(els.confSlider.value),
      fps: 90,
    }));
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleMessage(msg);
  };

  ws.onerror = () => {
    if (window.SENTRY_DEMO_MODE !== false) startDemo(liveVal);
    else {
      setConnState('idle');
      els.startBtn.disabled = false;
      els.sessionLabel.textContent = 'Real backend unavailable';
      alert('Real scanning backend is unavailable. Start the FastAPI YOLO server or configure SENTRY_API_URL.');
    }
  };

  ws.onclose = () => {
    if (demoTimer) return;
    setConnState('idle');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
  };
}

function stopMonitoring() {
  stopDemo();
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ action: 'stop' }));
    ws.close();
  }
  setConnState('idle');
  els.startBtn.disabled = false;
  els.stopBtn.disabled = true;
}

function startDemo(source = '') {
  stopDemo();
  setConnState('demo');
  els.startBtn.disabled = true;
  els.stopBtn.disabled = false;
  els.videoEmpty.style.display = 'none';
  els.videoFrame.style.display = 'none';
  startBrowserSource(source);
  els.sessionLabel.textContent = 'Browser demo mode';
  let frame = 0;
  demoTimer = setInterval(() => {
    frame += 1;
    const wave = (Math.sin(frame / 10) + 1) / 2;
    updateTelemetry({
      people_count: Math.round(8 + wave * 5),
      fps: 30,
      mean_magnitude: 0.8 + wave * 2.2,
      motion_std: 0.5 + wave * 1.8,
      direction_entropy: 0.25 + wave * 0.55,
      calibrating: frame <= calibTotalFrames,
      frame_idx: frame,
      anomalies: frame % 45 === 0 ? [{
        type: 'UNUSUAL_MOTION', label: 'Demo motion event', score: 0.72,
        detail: 'browser-only demonstration',
      }] : [],
    });
  }, 1000 / 30);
}

function stopDemo() {
  if (demoTimer) clearInterval(demoTimer);
  demoTimer = null;
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }
  els.cameraPreview.srcObject = null;
  els.cameraPreview.style.display = 'none';
  els.cctvPreview.removeAttribute('src');
  els.cctvPreview.style.display = 'none';
  els.startBtn.disabled = false;
  els.stopBtn.disabled = true;
}

async function startCameraPreview() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    els.cameraPreview.srcObject = cameraStream;
    els.cameraPreview.style.display = 'block';
  } catch (err) {
    els.sessionLabel.textContent = 'Demo mode · camera permission needed';
    console.warn('Camera preview unavailable:', err);
  }
}

function startBrowserSource(source) {
  const trimmedSource = (source || '').trim();
  if (/^https?:\/\//i.test(trimmedSource)) {
    els.cctvPreview.src = trimmedSource;
    els.cctvPreview.style.display = 'block';
    els.sessionLabel.textContent = 'Browser demo · CCTV link';
    els.cctvPreview.onerror = () => {
      els.sessionLabel.textContent = 'CCTV link blocked or unavailable';
    };
    return;
  }
  if (/^rtsp:\/\//i.test(trimmedSource)) {
    els.sessionLabel.textContent = 'RTSP needs the Python backend';
    return;
  }
  startCameraPreview();
}

function handleMessage(msg) {
  if (msg.type === 'started') {
    setConnState('live');
    els.stopBtn.disabled = false;
    els.sessionLabel.textContent = `Session ${msg.session_id.slice(0, 8)}`;
    els.videoEmpty.style.display = 'none';
    els.videoFrame.style.display = 'block';
  } else if (msg.type === 'frame') {
    els.videoFrame.src = `data:image/jpeg;base64,${msg.image}`;
    updateTelemetry(msg.info);
  } else if (msg.type === 'reconnecting') {
    setConnState('connecting');
    els.sessionLabel.textContent = `Reconnecting CCTV (${msg.attempt}/5)`;
  } else if (msg.type === 'ended') {
    setConnState('idle');
    els.stopBtn.disabled = true;
    els.startBtn.disabled = false;
    els.sessionLabel.textContent = 'Stream ended';
  } else if (msg.type === 'error') {
    setConnState('idle');
    els.startBtn.disabled = false;
    alert(`Stream error: ${msg.message}`);
  }
}

function setConnState(state) {
  els.connStatus.dataset.state = state;
  const label = { idle: 'OFFLINE', connecting: 'CONNECTING', live: 'LIVE', demo: 'DEMO' }[state] || 'OFFLINE';
  els.connStatus.querySelector('.status-text').textContent = label;
}

function resetUI() {
  els.alertTicker.innerHTML = '<div class="ticker-empty">No anomalies detected yet. System nominal.</div>';
  els.peopleCount.textContent = '0';
  els.fpsValue.textContent = '0.0';
  els.processingFps.textContent = '0.0';
  els.latencyValue.textContent = '0 ms';
  els.confidenceValue.textContent = '0%';
  els.fastRatioValue.textContent = '0%';
  graphSamples = [];
  behaviorSamples = [];
  els.behaviorState.textContent = 'WAITING FOR VIDEO';
  els.behaviorState.dataset.state = 'idle';
  drawBehaviorTimeline();
  ['meterMag', 'meterStd', 'meterEnt'].forEach(k => els[k].style.width = '0%');
  ['valMag', 'valStd', 'valEnt'].forEach(k => els[k].textContent = '0.000');
}

// ---------------- Telemetry update ----------------
function updateTelemetry(info) {
  els.peopleCount.textContent = info.people_count;
  els.fpsValue.textContent = info.fps.toFixed(1);
  els.processingFps.textContent = `${(info.processing_fps || 0).toFixed(1)}`;
  els.latencyValue.textContent = `${(info.latency_ms || 0).toFixed(0)} ms`;
  els.confidenceValue.textContent = `${((info.average_confidence || 0) * 100).toFixed(0)}%`;
  els.fastRatioValue.textContent = `${((info.fast_track_ratio || 0) * 100).toFixed(0)}%`;
  addGraphSample(info);
  addBehaviorSample(info);

  // meters are scaled heuristically for visual range; raw values shown alongside
  setMeter(els.meterMag, els.valMag, info.mean_magnitude, 6);
  setMeter(els.meterStd, els.valStd, info.motion_std, 6);
  setMeter(els.meterEnt, els.valEnt, info.direction_entropy, 1);

  if (info.calibrating) {
    els.calibOverlay.hidden = false;
    const pct = Math.min(100, (info.frame_idx / calibTotalFrames) * 100);
    els.calibFill.style.width = `${pct}%`;
    els.calibText.textContent = `Calibrating baseline… frame ${info.frame_idx}`;
  } else {
    els.calibOverlay.hidden = true;
  }

  if (info.anomalies && info.anomalies.length) {
    info.anomalies.forEach(a => {
      pushAlert(a, info.frame_idx);
      beepFor(a.type);
    });
  }
}

function addGraphSample(info) {
  graphSamples.push({
    speed: Math.min(1, (info.mean_track_speed || 0) / 20),
    variance: Math.min(1, (info.velocity_variance || 0) / 80),
    crowd: Math.min(1, info.fast_track_ratio || 0),
  });
  if (graphSamples.length > 90) graphSamples.shift();
  drawGraph();
}

function addBehaviorSample(info) {
  const anomalies = Array.isArray(info.anomalies) ? info.anomalies : [];
  const primary = anomalies.reduce((highest, anomaly) => (
    !highest || (anomaly.score || 0) > (highest.score || 0) ? anomaly : highest
  ), null);
  const type = primary ? primary.type : (info.calibrating ? 'CALIBRATING' : 'NORMAL');
  const sample = {
    frame: info.frame_idx,
    state: primary ? 'ANOMALY' : type,
    type: primary ? primary.type : null,
    label: primary ? primary.label : null,
  };
  behaviorSamples.push(sample);
  if (behaviorSamples.length > maxBehaviorSamples) behaviorSamples.shift();

  els.behaviorState.textContent = primary
    ? `ANOMALY · ${primary.type.replaceAll('_', ' ')}`
    : type === 'CALIBRATING' ? 'CALIBRATING BASELINE' : 'NORMAL';
  els.behaviorState.dataset.state = primary ? 'anomaly' : type.toLowerCase();
  drawBehaviorTimeline();
}

function drawBehaviorTimeline() {
  const canvas = els.behaviorTimeline;
  if (!canvas) return;
  const width = Math.max(220, canvas.parentElement.clientWidth || 220);
  const height = 58;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(0, 0, 0, .15)';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(120, 140, 150, .18)';
  ctx.beginPath();
  ctx.moveTo(0, 45);
  ctx.lineTo(width, 45);
  ctx.stroke();

  if (!behaviorSamples.length) {
    ctx.fillStyle = 'rgba(150, 165, 175, .55)';
    ctx.font = '10px monospace';
    ctx.fillText('NORMAL / ANOMALY HISTORY WILL APPEAR HERE', 8, 28);
    return;
  }

  const columnWidth = width / maxBehaviorSamples;
  const firstIndex = maxBehaviorSamples - behaviorSamples.length;
  let previousType = null;
  let lastLabelX = -Infinity;
  behaviorSamples.forEach((sample, index) => {
    const x = (firstIndex + index) * columnWidth;
    const color = behaviorColors[sample.type || sample.state] || (sample.type ? '#FF3B3B' : behaviorColors.NORMAL);
    ctx.fillStyle = color;
    ctx.fillRect(x, 17, Math.max(1, columnWidth + 0.5), 27);

    if (sample.type && sample.type !== previousType && x - lastLabelX > 48) {
      const label = sample.type.replace('_MOTION', '').replace('FIGHTING', 'FIGHT');
      ctx.fillStyle = color;
      ctx.font = '9px monospace';
      ctx.fillText(label, x + 2, 11);
      lastLabelX = x;
    }
    previousType = sample.type;
  });

  const firstFrame = behaviorSamples[0].frame;
  const lastFrame = behaviorSamples[behaviorSamples.length - 1].frame;
  ctx.fillStyle = 'rgba(150, 165, 175, .7)';
  ctx.font = '9px monospace';
  ctx.fillText(`FRAME ${firstFrame}`, 4, 55);
  const endLabel = `FRAME ${lastFrame}`;
  ctx.fillText(endLabel, Math.max(4, width - ctx.measureText(endLabel).width - 4), 55);
  canvas.title = behaviorSamples.slice(-12).map(sample => (
    sample.type ? `Frame ${sample.frame}: ${sample.label || sample.type}` : `Frame ${sample.frame}: ${sample.state.toLowerCase()}`
  )).join('\n');
  canvas.onmousemove = event => {
    const bounds = canvas.getBoundingClientRect();
    const visibleIndex = Math.floor(((event.clientX - bounds.left) / bounds.width) * maxBehaviorSamples);
    const sampleIndex = visibleIndex - firstIndex;
    const sample = behaviorSamples[sampleIndex];
    if (sample) {
      canvas.title = sample.type
        ? `Frame ${sample.frame}: ${sample.label || sample.type}`
        : `Frame ${sample.frame}: ${sample.state.toLowerCase()}`;
    }
  };
  canvas.onmouseleave = () => {
    canvas.title = behaviorSamples.slice(-12).map(sample => (
      sample.type ? `Frame ${sample.frame}: ${sample.label || sample.type}` : `Frame ${sample.frame}: ${sample.state.toLowerCase()}`
    )).join('\n');
  };
}

function drawGraph() {
  const canvas = els.motionGraph;
  if (!canvas) return;
  const graphWrap = canvas.parentElement;
  const width = Math.max(260, Math.min(900, graphWrap.clientWidth || 260));
  const height = 90;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(120, 140, 150, .18)';
  ctx.lineWidth = 1;
  for (let y = 15; y < height; y += 20) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
  }
  if (graphSamples.length === 0) {
    ctx.fillStyle = 'rgba(150, 165, 175, .55)';
    ctx.font = '10px monospace';
    ctx.fillText('WAITING FOR LIVE MOTION DATA', 10, height / 2 + 3);
  }
  [['speed', '#00e676'], ['variance', '#00b8d4'], ['crowd', '#ffb300']].forEach(([key, color]) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    graphSamples.forEach((sample, index) => {
      const x = graphSamples.length < 2 ? 0 : index * width / (graphSamples.length - 1);
      const y = height - 6 - sample[key] * (height - 12);
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
}

function unlockAlertAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    audioContext = audioContext || new AudioContextClass();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(error => console.warn('Alert sound could not be enabled:', error));
    }
  } catch (error) {
    console.warn('Alert sound unavailable:', error);
  }
}

function toggleAlertSound() {
  alertSoundEnabled = !alertSoundEnabled;
  els.soundToggle.textContent = `Alert sound: ${alertSoundEnabled ? 'on' : 'off'}`;
  els.soundToggle.setAttribute('aria-pressed', String(alertSoundEnabled));
  if (alertSoundEnabled) {
    unlockAlertAudio();
    playAlertTone('PANIC');
  }
}

function beepFor(type) {
  if (!alertSoundEnabled) return;
  const now = Date.now();
  if (now - lastBeepAt < 1800) return;
  lastBeepAt = now;
  playAlertTone(type);
}

function playAlertTone(type) {
  if (!alertSoundEnabled || !audioContext || audioContext.state !== 'running') return;
  try {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const startAt = audioContext.currentTime;
    const frequency = type === 'PANIC' ? 880 : type === 'FIGHTING' ? 740 : 660;
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, startAt);
    [0, 0.22].forEach(offset => {
      gain.gain.setValueAtTime(0.0001, startAt + offset);
      gain.gain.linearRampToValueAtTime(0.12, startAt + offset + 0.025);
      gain.gain.setValueAtTime(0.12, startAt + offset + 0.12);
      gain.gain.linearRampToValueAtTime(0.0001, startAt + offset + 0.16);
    });
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + 0.42);
  } catch (error) {
    console.warn('Alert sound unavailable:', error);
  }
}

function setMeter(meterEl, valueEl, value, maxScale) {
  const pct = Math.max(0, Math.min(100, (value / maxScale) * 100));
  meterEl.style.width = `${pct}%`;
  valueEl.textContent = value.toFixed(3);
}

function pushAlert(anomaly, frameIdx) {
  // remove empty-state placeholder if present
  const empty = els.alertTicker.querySelector('.ticker-empty');
  if (empty) empty.remove();

  const card = document.createElement('div');
  card.className = 'alert-card';
  card.dataset.type = anomaly.type;
  const time = new Date().toLocaleTimeString('en-GB');
  card.innerHTML = `
    <div class="alert-card-top">
      <span>${anomaly.label}</span>
      <span class="alert-card-score">${(anomaly.score * 100).toFixed(0)}%</span>
    </div>
    <div class="alert-card-meta">frame ${frameIdx} · ${time}${anomaly.detail ? ' · ' + anomaly.detail : ''}</div>
  `;
  els.alertTicker.prepend(card);

  // cap ticker length for performance
  const cards = els.alertTicker.querySelectorAll('.alert-card');
  if (cards.length > 40) cards[cards.length - 1].remove();
}
