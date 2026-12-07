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
  analysisAudit: document.getElementById('analysisAudit'),
  analysisFrame: document.getElementById('analysisFrame'),
  previewFrame: document.getElementById('previewFrame'),
  alertCount: document.getElementById('alertCount'),
  exportResults: document.getElementById('exportResults'),
  loginView: document.getElementById('loginView'),
  appShell: document.getElementById('appShell'),
  googleSignInBtn: document.getElementById('googleSignInBtn'),
  loginMessage: document.getElementById('loginMessage'),
  userMenu: document.getElementById('userMenu'),
  userName: document.getElementById('userName'),
  userEmail: document.getElementById('userEmail'),
  userAvatar: document.getElementById('userAvatar'),
  signOutBtn: document.getElementById('signOutBtn'),
  mobileNavToggle: document.getElementById('mobileNavToggle'),
  sidebarBackdrop: document.getElementById('sidebarBackdrop'),
  cameraCard: document.getElementById('cameraCard'),
  fullscreenBtn: document.getElementById('fullscreenBtn'),
  webcamBtn: document.getElementById('webcamBtn'),
  themeToggle: document.getElementById('themeToggle'),
  pageLiveStatus: document.getElementById('pageLiveStatus'),
  healthStatus: document.getElementById('healthStatus'),
  stripHealth: document.getElementById('stripHealth'),
  stripConnection: document.getElementById('stripConnection'),
  monitorDuration: document.getElementById('monitorDuration'),
  peopleInsight: document.getElementById('peopleInsight'),
  anomalyInsight: document.getElementById('anomalyInsight'),
  navAlertCount: document.getElementById('navAlertCount'),
  themeSelect: document.getElementById('themeSelect'),
  settingsSoundToggle: document.getElementById('settingsSoundToggle'),
  adminPanel: document.getElementById('adminPanel'),
  userAccessNote: document.getElementById('userAccessNote'),
  adminUserForm: document.getElementById('adminUserForm'),
  authorizedEmail: document.getElementById('authorizedEmail'),
  authorizedRole: document.getElementById('authorizedRole'),
  authorizedUsers: document.getElementById('authorizedUsers'),
  adminMessage: document.getElementById('adminMessage'),
  refreshAdminAudit: document.getElementById('refreshAdminAudit'),
  adminAuditBody: document.getElementById('adminAuditBody'),
  sessionAdminMessage: document.getElementById('sessionAdminMessage'),
  sessionTable: document.getElementById('sessionTable'),
  sessionNoteDialog: document.getElementById('sessionNoteDialog'),
  sessionNoteForm: document.getElementById('sessionNoteForm'),
  sessionNoteInput: document.getElementById('sessionNoteInput'),
  sessionNoteMessage: document.getElementById('sessionNoteMessage'),
  cancelSessionNote: document.getElementById('cancelSessionNote'),
  sessionTotal: document.getElementById('sessionTotal'),
  frameTotal: document.getElementById('frameTotal'),
  eventTotal: document.getElementById('eventTotal'),
  sessionSelect: document.getElementById('sessionSelect'),
  historyAlertsBody: document.getElementById('historyAlertsBody'),
  alertSearch: document.getElementById('alertSearch'),
  alertTypeFilter: document.getElementById('alertTypeFilter'),
  alertSeverityFilter: document.getElementById('alertSeverityFilter'),
  alertDateFilter: document.getElementById('alertDateFilter'),
  alertSortOrder: document.getElementById('alertSortOrder'),
  alertResultCount: document.getElementById('alertResultCount'),
  analyticsGraph: document.getElementById('analyticsGraph'),
  refreshAnalytics: document.getElementById('refreshAnalytics'),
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
let authClient = null;
let currentUser = null;
let authFailureMessage = '';
let expiredSessionCleanup = null;
let activatingSessionToken = null;
let activeSessionToken = null;
let activeSessionId = null;
let monitoringStartedAt = null;
let currentView = 'dashboard';
let savedSessions = [];
let savedAnomalyEvents = [];
let selectedFrameMetrics = [];
let uploadedSourcePath = null;
let uploadInProgress = false;
let sourceSelectionVersion = 0;
let calibTotalFrames = 60; // mirrors backend default; cosmetic only
const previewFps = 12;
let demoTimer = null;
let graphSamples = [];
let behaviorSamples = [];
let anomalyEvents = [];
let lastAnalyzedFrame = 0;
let missingAnalysisFrames = 0;
let dashboardDrawScheduled = false;
let lastBeepAt = 0;
let audioContext = null;
let alertSoundEnabled = true;
const maxBehaviorSamples = 180;
const apiBase = (window.SENTRY_API_URL || window.location.origin).replace(/\/$/, '');
const behaviorColors = {
  NORMAL: '#3DDC84',
  CALIBRATING: '#FFB020',
  PANIC: '#FF3B3B',
  FIGHTING: '#F06B72',
  RUNNING: '#FF9F43',
  UNUSUAL_MOTION: '#2FB7E0',
  THREAT: '#D76BFF',
};
const alertSeverity = {
  PANIC: 'critical',
  FIGHTING: 'critical',
  THREAT: 'high',
  RUNNING: 'high',
  SUDDEN_MOVEMENT: 'high',
  ABNORMAL_DENSITY: 'medium',
  UNUSUAL_MOTION: 'medium',
};
function apiUrl(path) {
  return `${apiBase}${path}`;
}

function websocketUrl(path) {
  const url = new URL(apiUrl(path));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

function showLogin(message = '') {
  currentUser = null;
  els.appShell.hidden = true;
  els.loginView.hidden = false;
  els.userMenu.hidden = true;
  els.loginMessage.textContent = message;
}

function clearExpiredSession() {
  if (expiredSessionCleanup) return expiredSessionCleanup;

  expiredSessionCleanup = (async () => {
    authFailureMessage = 'Your sign-in session expired or was revoked. Sign in again.';
    activeSessionToken = null;
    activatingSessionToken = null;
    currentUser = null;
    showLogin(authFailureMessage);
    await stopMonitoring();

    try {
      const { error } = await authClient.auth.signOut({ scope: 'local' });
      if (error) {
        authFailureMessage += ` Could not clear the saved session: ${error.message}`;
        showLogin(authFailureMessage);
      }
    } catch (error) {
      authFailureMessage += ` Could not clear the saved session: ${error.message}`;
      showLogin(authFailureMessage);
    }
  })().finally(() => {
    expiredSessionCleanup = null;
  });

  return expiredSessionCleanup;
}

async function initializeAuth() {
  const supabase = window.supabase;
  if (!supabase || !window.SENTRY_SUPABASE_URL || !window.SENTRY_SUPABASE_ANON_KEY) {
    showLogin('Authentication is not configured. Set the Supabase URL and public anon key in frontend/config.js.');
    els.googleSignInBtn.disabled = true;
    return;
  }

  authClient = supabase.createClient(window.SENTRY_SUPABASE_URL, window.SENTRY_SUPABASE_ANON_KEY);
  els.googleSignInBtn.addEventListener('click', async () => {
    authFailureMessage = '';
    els.googleSignInBtn.disabled = true;
    els.loginMessage.textContent = 'Redirecting to Google…';
    const { error } = await authClient.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      els.loginMessage.textContent = `Sign-in failed: ${error.message}`;
      els.googleSignInBtn.disabled = false;
    }
  });
  els.signOutBtn.addEventListener('click', async () => {
    await stopMonitoring();
    await authClient.auth.signOut();
    authFailureMessage = '';
    activeSessionToken = null;
    showLogin();
  });
  authClient.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (event === 'SIGNED_OUT' || !session) {
        activeSessionToken = null;
        activatingSessionToken = null;
        showLogin(authFailureMessage);
      } else {
        activateSession(session);
      }
    }, 0);
  });

  const { data, error } = await authClient.auth.getSession();
  if (error) {
    showLogin(`Could not restore sign-in: ${error.message}`);
    return;
  }
  if (data.session) await activateSession(data.session);
  else showLogin();
}

async function activateSession(session) {
  const accessToken = session.access_token;
  if (activeSessionToken === accessToken || activatingSessionToken === accessToken) return;
  activatingSessionToken = accessToken;
  try {
    const response = await fetch(apiUrl('/api/auth/me'), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 401) {
      await clearExpiredSession();
      return;
    }
    const user = await response.json();
    if (!response.ok) throw new Error(user.detail || 'This account is not authorized.');
    currentUser = user;
    activeSessionToken = accessToken;
    authFailureMessage = '';
    els.userName.textContent = user.name || user.email;
    els.userEmail.textContent = user.email;
    els.userAvatar.textContent = (user.name || user.email).slice(0, 1).toUpperCase();
    els.userMenu.hidden = false;
    els.loginView.hidden = true;
    els.appShell.hidden = false;
    els.loginMessage.textContent = '';
    els.googleSignInBtn.disabled = false;
    els.adminPanel.hidden = user.role !== 'admin';
    els.userAccessNote.hidden = user.role === 'admin';
    await loadAnalytics();
    if (user.role === 'admin') await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
  } catch (error) {
    authFailureMessage = error.message;
    showLogin(error.message);
  } finally {
    if (activatingSessionToken === accessToken) activatingSessionToken = null;
  }
}

async function apiFetch(path, options = {}) {
  const { data, error } = await authClient.auth.getSession();
  if (error || !data.session) throw new Error('Your sign-in expired. Sign in again.');
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${data.session.access_token}`);
  const response = await fetch(apiUrl(path), { ...options, headers });
  if (response.status === 401) {
    await clearExpiredSession();
    throw new Error(authFailureMessage);
  }
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error((result && result.detail) || `Request failed (${response.status}).`);
  return result;
}

function setTheme(theme) {
  const selected = ['dark', 'light', 'system'].includes(theme) ? theme : 'dark';
  const applied = selected === 'system'
    ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
    : selected;
  document.documentElement.dataset.theme = applied;
  els.themeSelect.value = selected;
  els.themeToggle.setAttribute('aria-label', `Switch to ${applied === 'dark' ? 'light' : 'dark'} theme`);
  els.themeToggle.title = `Switch to ${applied === 'dark' ? 'light' : 'dark'} theme`;
  localStorage.setItem('sentry-theme', selected);
  drawGraph();
  drawBehaviorTimeline();
  drawAnalyticsGraph();
}

function setView(view) {
  if (!document.querySelector(`[data-page="${view}"]`)) return;
  currentView = view;
  document.querySelectorAll('.page-view').forEach(page => {
    const active = page.dataset.page === view;
    page.hidden = !active;
    page.classList.toggle('active', active);
  });
  document.querySelectorAll('.nav-item').forEach(button => {
    button.classList.toggle('active', button.dataset.view === view);
  });
  if (view === 'analytics' || view === 'alerts') loadAnalytics();
  if (view === 'settings' && currentUser && currentUser.role === 'admin') {
    loadAuthorizedUsers();
    loadAdminAudit();
  }
  if (view === 'analytics') requestAnimationFrame(drawAnalyticsGraph);
  closeMobileNav();
}

function openMobileNav() {
  els.appShell.classList.add('nav-open');
  els.sidebarBackdrop.hidden = false;
  els.mobileNavToggle.setAttribute('aria-expanded', 'true');
  els.mobileNavToggle.setAttribute('aria-label', 'Close navigation');
}

function closeMobileNav() {
  els.appShell.classList.remove('nav-open');
  els.sidebarBackdrop.hidden = true;
  els.mobileNavToggle.setAttribute('aria-expanded', 'false');
  els.mobileNavToggle.setAttribute('aria-label', 'Open navigation');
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
  drawAnalyticsGraph();
});

document.querySelectorAll('.nav-item, [data-view-link]').forEach(button => {
  button.addEventListener('click', () => setView(button.dataset.view || button.dataset.viewLink));
});
els.mobileNavToggle.addEventListener('click', () => {
  if (els.appShell.classList.contains('nav-open')) closeMobileNav();
  else openMobileNav();
});
els.sidebarBackdrop.addEventListener('click', closeMobileNav);
els.themeSelect.addEventListener('change', () => setTheme(els.themeSelect.value));
els.themeToggle.addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
els.settingsSoundToggle.addEventListener('click', toggleAlertSound);
els.refreshAnalytics.addEventListener('click', loadAnalytics);
els.sessionSelect.addEventListener('change', loadSelectedSession);
els.adminUserForm.addEventListener('submit', addAuthorizedUser);
els.authorizedUsers.addEventListener('click', manageAuthorizedUser);
els.refreshAdminAudit.addEventListener('click', loadAdminAudit);
els.sessionTable.addEventListener('click', handleSessionTableAction);
els.sessionNoteForm.addEventListener('submit', saveSessionNote);
els.cancelSessionNote.addEventListener('click', () => els.sessionNoteDialog.close());
[
  els.alertSearch,
  els.alertTypeFilter,
  els.alertSeverityFilter,
  els.alertDateFilter,
  els.alertSortOrder,
].forEach(control => {
  control.addEventListener(control === els.alertSearch ? 'input' : 'change', renderSavedAlerts);
});
els.webcamBtn.addEventListener('click', () => {
  sourceSelectionVersion += 1;
  uploadInProgress = false;
  uploadedSourcePath = null;
  els.fileDropText.textContent = 'Drop a video or click to browse';
  els.fileInput.value = '';
  els.liveSource.value = '0';
  els.webcamBtn.classList.add('is-selected');
  els.liveSource.focus();
});
els.liveSource.addEventListener('input', () => {
  sourceSelectionVersion += 1;
  uploadInProgress = false;
  uploadedSourcePath = null;
  els.fileDropText.textContent = 'Drop a video or click to browse';
  els.webcamBtn.classList.remove('is-selected');
});
els.fullscreenBtn.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (els.cameraCard.requestFullscreen) await els.cameraCard.requestFullscreen();
    else throw new Error('Fullscreen mode is not supported by this browser.');
  } catch (error) {
    els.sessionLabel.textContent = `Fullscreen unavailable: ${error.message}`;
  }
});
document.addEventListener('fullscreenchange', () => {
  const isFullscreen = document.fullscreenElement === els.cameraCard;
  els.fullscreenBtn.textContent = isFullscreen ? '×' : '⛶';
  els.fullscreenBtn.setAttribute('aria-label', isFullscreen ? 'Exit fullscreen camera view' : 'View camera feed fullscreen');
});
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (localStorage.getItem('sentry-theme') === 'system') setTheme('system');
});
setTheme(localStorage.getItem('sentry-theme') || 'dark');
initializeAuth();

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
  if (els.fileInput.files.length) {
    els.webcamBtn.classList.remove('is-selected');
    handleFile(els.fileInput.files[0]);
  }
});

async function handleFile(file) {
  const selectionVersion = ++sourceSelectionVersion;
  uploadedSourcePath = null;
  uploadInProgress = true;
  els.liveSource.value = '';
  els.webcamBtn.classList.remove('is-selected');
  els.fileDropText.textContent = `Uploading "${file.name}"…`;
  const form = new FormData();
  form.append('file', file);
  try {
    const data = await apiFetch('/api/upload', { method: 'POST', body: form });
    if (selectionVersion !== sourceSelectionVersion) return;
    uploadedSourcePath = data.source;
    els.fileDropText.textContent = `✓ ${data.filename} ready`;
  } catch (err) {
    if (selectionVersion !== sourceSelectionVersion) return;
    els.fileDropText.textContent = 'Upload failed';
    els.sessionLabel.textContent = err.message;
  } finally {
    if (selectionVersion === sourceSelectionVersion) uploadInProgress = false;
    els.fileInput.value = '';
  }
}

// ---------------- Start / Stop ----------------
els.startBtn.addEventListener('click', startMonitoring);
els.stopBtn.addEventListener('click', stopMonitoring);
els.soundToggle.addEventListener('click', toggleAlertSound);
els.exportResults.addEventListener('click', downloadResults);

async function startMonitoring() {
  if (!currentUser || !authClient) {
    showLogin('Sign in with an authorized account before starting monitoring.');
    return;
  }
  if (uploadInProgress) {
    els.sessionLabel.textContent = 'Wait for the selected video to finish uploading.';
    return;
  }
  const source = uploadedSourcePath || els.liveSource.value.trim();
  if (!source) {
    els.sessionLabel.textContent = 'Choose a video or enter/select a live feed source before starting.';
    return;
  }
  const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
  if (sessionError || !sessionData.session) {
    showLogin('Your sign-in expired. Sign in again before monitoring.');
    return;
  }
  unlockAlertAudio();

  resetUI();
  activeSessionId = null;
  monitoringStartedAt = null;
  els.sessionLabel.textContent = 'Starting monitoring…';
  setConnState('connecting');
  els.startBtn.disabled = true;

  ws = new WebSocket(websocketUrl('/ws/stream'));

  ws.onopen = () => {
    ws.send(JSON.stringify({
      source: source,
      model: els.modelSelect.value,
      conf: parseFloat(els.confSlider.value),
      fps: 90,
      preview_fps: previewFps,
      access_token: sessionData.session.access_token,
    }));
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleMessage(msg);
  };

  ws.onerror = () => {
    if (window.SENTRY_DEMO_MODE !== false) startDemo(source);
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
    if (activeSessionId && currentUser) loadAnalytics();
  };
}

async function stopMonitoring() {
  stopDemo();
  monitoringStartedAt = null;
  if (ws && ws.readyState === WebSocket.OPEN) {
    const activeSocket = ws;
    const socketClosed = new Promise(resolve => activeSocket.addEventListener('close', resolve, { once: true }));
    activeSocket.send(JSON.stringify({ action: 'stop' }));
    setConnState('idle');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    await Promise.race([socketClosed, new Promise(resolve => setTimeout(resolve, 10000))]);
    if (activeSocket.readyState !== WebSocket.CLOSED) activeSocket.close();
  }
  setConnState('idle');
  els.startBtn.disabled = false;
  els.stopBtn.disabled = true;
  if (activeSessionId && currentUser) loadAnalytics();
}

function startDemo(source = '') {
  stopDemo();
  setConnState('demo');
  els.startBtn.disabled = true;
  els.stopBtn.disabled = false;
  els.videoEmpty.style.display = startBrowserSource(source) ? 'none' : '';
  els.videoFrame.style.display = 'none';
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
  els.cameraPreview.srcObject = null;
  els.cameraPreview.style.display = 'none';
  els.cctvPreview.removeAttribute('src');
  els.cctvPreview.style.display = 'none';
  els.startBtn.disabled = false;
  els.stopBtn.disabled = true;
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
    return true;
  }
  if (/^rtsp:\/\//i.test(trimmedSource)) {
    els.sessionLabel.textContent = 'RTSP needs the Python backend';
  } else if (trimmedSource === '0') {
    els.sessionLabel.textContent = 'Server webcam needs the Python backend. No browser camera was opened.';
  } else {
    els.sessionLabel.textContent = 'This source needs the Python backend. No browser camera was opened.';
  }
  return false;
}

function handleMessage(msg) {
  if (msg.type === 'started') {
    activeSessionId = msg.session_id;
    monitoringStartedAt = Date.now();
    setConnState('live');
    els.stopBtn.disabled = false;
    els.sessionLabel.textContent = `Session ${msg.session_id.slice(0, 8)}`;
    els.pageLiveStatus.textContent = 'Live monitoring';
    els.healthStatus.textContent = 'Healthy';
    els.stripHealth.textContent = 'Healthy';
    els.videoEmpty.style.display = 'none';
    els.videoFrame.style.display = 'block';
  } else if (msg.type === 'frame') {
    if (msg.image) {
      els.videoFrame.src = `data:image/jpeg;base64,${msg.image}`;
      els.previewFrame.textContent = msg.info.frame_idx;
    }
    updateTelemetry(msg.info);
  } else if (msg.type === 'reconnecting') {
    setConnState('connecting');
    els.sessionLabel.textContent = `Reconnecting CCTV (${msg.attempt}/5)`;
  } else if (msg.type === 'ended') {
    monitoringStartedAt = null;
    setConnState('idle');
    els.stopBtn.disabled = true;
    els.startBtn.disabled = false;
    els.sessionLabel.textContent = 'Stream ended';
    els.pageLiveStatus.textContent = 'Session complete';
  } else if (msg.type === 'error') {
    monitoringStartedAt = null;
    setConnState('idle');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    els.pageLiveStatus.textContent = 'Stream error';
    els.healthStatus.textContent = 'Check connection';
    els.stripHealth.textContent = 'Attention';
    els.sessionLabel.textContent = msg.message;
  } else if (msg.type === 'warning') {
    els.healthStatus.textContent = 'Storage issue';
    els.stripHealth.textContent = 'Storage issue';
    els.sessionLabel.textContent = msg.message;
  }
}

function setConnState(state) {
  els.connStatus.dataset.state = state;
  document.querySelector('.page-live').dataset.state = state;
  const label = { idle: 'OFFLINE', connecting: 'CONNECTING', live: 'LIVE', demo: 'DEMO' }[state] || 'OFFLINE';
  els.connStatus.querySelector('.status-text').textContent = label;
  els.stripConnection.textContent = state === 'live' ? 'Connected' : state === 'connecting' ? 'Connecting' : 'Offline';
  if (state === 'idle') els.pageLiveStatus.textContent = 'Standby';
  if (state === 'connecting') els.pageLiveStatus.textContent = 'Connecting to source…';
}

function resetUI() {
  els.alertTicker.innerHTML = '<div class="ticker-empty">No anomalies detected yet. System nominal.</div>';
  els.analysisAudit.textContent = 'ANALYSIS WAITING';
  els.analysisAudit.dataset.state = 'idle';
  els.analysisFrame.textContent = '0';
  els.previewFrame.textContent = '—';
  els.alertCount.textContent = '0 events';
  els.navAlertCount.textContent = '0';
  els.anomalyInsight.textContent = '0';
  els.exportResults.disabled = true;
  els.monitorDuration.textContent = '00:00:00';
  els.peopleCount.textContent = '0';
  els.fpsValue.textContent = '0.0';
  els.processingFps.textContent = '0.0';
  els.latencyValue.textContent = '0 ms';
  els.confidenceValue.textContent = '0%';
  els.fastRatioValue.textContent = '0%';
  els.peopleInsight.textContent = '0';
  graphSamples = [];
  behaviorSamples = [];
  anomalyEvents = [];
  lastAnalyzedFrame = 0;
  missingAnalysisFrames = 0;
  els.behaviorState.textContent = 'WAITING FOR VIDEO';
  els.behaviorState.dataset.state = 'idle';
  drawBehaviorTimeline();
  ['meterMag', 'meterStd', 'meterEnt'].forEach(k => els[k].style.width = '0%');
  ['valMag', 'valStd', 'valEnt'].forEach(k => els[k].textContent = '0.000');
}

// ---------------- Telemetry update ----------------
function updateTelemetry(info) {
  if (lastAnalyzedFrame && info.frame_idx > lastAnalyzedFrame + 1) {
    missingAnalysisFrames += info.frame_idx - lastAnalyzedFrame - 1;
  }
  lastAnalyzedFrame = info.frame_idx;
  els.analysisFrame.textContent = info.frame_idx;
  els.analysisAudit.textContent = missingAnalysisFrames
    ? `ANALYSIS GAP · ${missingAnalysisFrames} FRAME(S)`
    : info.calibrating ? 'CALIBRATING · EVERY FRAME' : 'LIVE · EVERY FRAME';
  els.analysisAudit.dataset.state = missingAnalysisFrames ? 'warning' : 'live';
  els.exportResults.disabled = false;

  els.peopleCount.textContent = info.people_count;
  els.peopleInsight.textContent = info.people_count;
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

  const receivedAnomalies = Boolean(info.anomalies && info.anomalies.length);
  if (receivedAnomalies) {
    info.anomalies.forEach(a => {
      const event = {
        session_id: activeSessionId,
        frame_idx: info.frame_idx,
        detected_at: new Date().toISOString(),
        ...a,
      };
      anomalyEvents.push(event);
      pushAlert(a, info.frame_idx, event.detected_at);
      beepFor(a.type);
    });
  }

  els.anomalyInsight.textContent = anomalyEvents.length;
  els.navAlertCount.textContent = anomalyEvents.length;
  els.alertCount.textContent = anomalyEvents.length > 40
    ? `${anomalyEvents.length} detections · latest 40 shown`
    : `${anomalyEvents.length} detection${anomalyEvents.length === 1 ? '' : 's'} · all shown`;
  if (currentView === 'alerts' && receivedAnomalies) renderSavedAlerts();
}

function addGraphSample(info) {
  graphSamples.push({
    speed: Math.min(1, (info.mean_track_speed || 0) / 20),
    variance: Math.min(1, (info.velocity_variance || 0) / 80),
    crowd: Math.min(1, info.fast_track_ratio || 0),
  });
  if (graphSamples.length > 90) graphSamples.shift();
  scheduleDashboardDraw();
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
  scheduleDashboardDraw();
}

function scheduleDashboardDraw() {
  if (dashboardDrawScheduled) return;
  dashboardDrawScheduled = true;
  requestAnimationFrame(() => {
    dashboardDrawScheduled = false;
    drawGraph();
    drawBehaviorTimeline();
  });
}

function mergedAnomalyEvents() {
  const combined = [...anomalyEvents, ...savedAnomalyEvents];
  const seen = new Set();
  return combined.filter(event => {
    const key = `${event.session_id || ''}:${event.frame_idx}:${event.type}:${event.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((left, right) => new Date(right.detected_at || right.created_at) - new Date(left.detected_at || left.created_at));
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
  els.settingsSoundToggle.textContent = `Alert sound: ${alertSoundEnabled ? 'on' : 'off'}`;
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

function pushAlert(anomaly, frameIdx, detectedAt) {
  // remove empty-state placeholder if present
  const empty = els.alertTicker.querySelector('.ticker-empty');
  if (empty) empty.remove();

  const card = document.createElement('div');
  card.className = 'alert-card';
  card.dataset.type = anomaly.type;
  const time = new Date(detectedAt).toLocaleTimeString('en-GB');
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

function downloadResults() {
  const events = currentView === 'alerts' ? getFilteredAnomalyEvents() : anomalyEvents;
  const columns = ['Session', 'Frame', 'Detected at', 'Type', 'Label', 'Score', 'Details', 'Track IDs', 'Region'];
  const escapeCell = value => {
    let text = value == null ? '' : String(value);
    if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = events.map(event => [
    event.session_id || activeSessionId || '',
    event.frame_idx,
    event.detected_at || event.created_at,
    event.type,
    event.label,
    event.score,
    event.detail,
    Array.isArray(event.track_ids) ? event.track_ids.join('; ') : event.track_ids,
    Array.isArray(event.region) ? event.region.join('; ') : event.region,
  ]);
  const csv = [columns, ...rows].map(row => row.map(escapeCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sentry-detections-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadAnalytics() {
  if (!currentUser) return;
  try {
    const [sessionResult, events] = await Promise.all([
      apiFetch('/api/analytics/sessions'),
      apiFetch('/api/analytics/events'),
    ]);
    savedSessions = sessionResult.sessions || [];
    savedAnomalyEvents = events || [];
    els.sessionTotal.textContent = savedSessions.length;
    els.frameTotal.textContent = savedSessions.reduce((total, session) => total + Number(session.total_frames || 0), 0).toLocaleString();
    els.eventTotal.textContent = savedSessions.reduce((total, session) => total + Number(session.anomaly_count || 0), 0).toLocaleString();
    els.exportResults.disabled = savedAnomalyEvents.length === 0 && anomalyEvents.length === 0;
    renderSessionHistory();
    renderSavedAlerts();
    const previousSelection = els.sessionSelect.value;
    els.sessionSelect.replaceChildren(new Option('Select a saved session', ''));
    savedSessions.forEach(session => {
      const owner = currentUser.role === 'admin' && session.owner_email
        ? ` · ${session.owner_email}`
        : '';
      const option = new Option(
        `${new Date(session.started_at).toLocaleString()} · ${session.anomaly_count || 0} alerts${owner}`,
        session.id,
      );
      els.sessionSelect.add(option);
    });
    if (savedSessions.some(session => session.id === previousSelection)) {
      els.sessionSelect.value = previousSelection;
    } else if (savedSessions.length) {
      els.sessionSelect.value = savedSessions[0].id;
    }
    await loadSelectedSession();
  } catch (error) {
    els.sessionTable.replaceChildren(makeTableMessage(error.message, 9));
    els.historyAlertsBody.replaceChildren(makeTableMessage(error.message, 6));
  }
}

function makeTableMessage(message, colSpan) {
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.colSpan = colSpan;
  cell.textContent = message;
  row.append(cell);
  return row;
}

function addTableRow(body, values) {
  const row = document.createElement('tr');
  values.forEach(value => {
    const cell = document.createElement('td');
    cell.textContent = value == null ? '—' : String(value);
    row.append(cell);
  });
  body.append(row);
}

function renderSessionHistory() {
  els.sessionTable.replaceChildren();
  if (!savedSessions.length) {
    els.sessionTable.append(makeTableMessage('No saved sessions yet. Start monitoring to create history.', 9));
    return;
  }
  savedSessions.forEach(session => {
    const row = document.createElement('tr');
    [
      new Date(session.started_at).toLocaleString(),
      String(session.source_kind || '—').replace('_', ' '),
      session.model,
      Number(session.total_frames || 0).toLocaleString(),
      Number(session.anomaly_count || 0).toLocaleString(),
      session.status,
      currentUser && currentUser.role === 'admin' ? session.owner_email || '—' : 'You',
    ].forEach(value => {
      const cell = document.createElement('td');
      cell.textContent = value == null ? '—' : String(value);
      row.append(cell);
    });

    const noteCell = document.createElement('td');
    noteCell.className = 'session-note-cell';
    noteCell.textContent = session.admin_note || '—';
    row.append(noteCell);

    const actionCell = document.createElement('td');
    if (currentUser && currentUser.role === 'admin') {
      actionCell.className = 'session-actions';
      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.className = 'text-button';
      editButton.dataset.action = 'edit-note';
      editButton.dataset.sessionId = session.id;
      editButton.textContent = 'Edit note';
      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'text-button danger-button';
      deleteButton.dataset.action = 'delete-session';
      deleteButton.dataset.sessionId = session.id;
      deleteButton.textContent = 'Delete';
      actionCell.append(editButton, deleteButton);
    } else {
      actionCell.textContent = '—';
    }
    row.append(actionCell);
    els.sessionTable.append(row);
  });
}

function renderSavedAlerts() {
  els.historyAlertsBody.replaceChildren();
  const events = getFilteredAnomalyEvents();
  const allEvents = mergedAnomalyEvents();
  els.alertResultCount.textContent = `Showing ${events.length} of ${allEvents.length} alert${allEvents.length === 1 ? '' : 's'}`;
  els.exportResults.disabled = events.length === 0;
  if (!events.length) {
    const hasFilters = Boolean(
      els.alertSearch.value.trim()
      || els.alertTypeFilter.value
      || els.alertSeverityFilter.value
      || els.alertDateFilter.value
    );
    els.historyAlertsBody.append(makeTableMessage(
      hasFilters ? 'No alerts match these filters.' : 'No saved anomaly detections yet.',
      6,
    ));
    return;
  }
  events.forEach(event => {
    addTableRow(els.historyAlertsBody, [
      event.frame_idx,
      new Date(event.detected_at).toLocaleString(),
      event.type,
      event.label,
      `${(Number(event.score || 0) * 100).toFixed(0)}%`,
      String(event.session_id).slice(0, 8),
    ]);
  });
}

function getFilteredAnomalyEvents() {
  const search = els.alertSearch.value.trim().toLowerCase();
  const type = els.alertTypeFilter.value;
  const severity = els.alertSeverityFilter.value;
  const date = els.alertDateFilter.value;
  const events = mergedAnomalyEvents().filter(event => {
    const eventType = String(event.type || '').toUpperCase();
    const timestamp = new Date(event.detected_at || event.created_at);
    const localDate = Number.isNaN(timestamp.getTime())
      ? ''
      : `${timestamp.getFullYear()}-${String(timestamp.getMonth() + 1).padStart(2, '0')}-${String(timestamp.getDate()).padStart(2, '0')}`;
    const searchable = [
      event.type,
      event.label,
      event.detail,
      `frame ${event.frame_idx}`,
      event.session_id,
    ].join(' ').toLowerCase();
    return (!search || searchable.includes(search))
      && (!type || eventType === type)
      && (!severity || alertSeverity[eventType] === severity)
      && (!date || localDate === date);
  });
  const direction = els.alertSortOrder.value === 'oldest' ? 1 : -1;
  events.sort((left, right) => {
    const leftTime = new Date(left.detected_at || left.created_at).getTime() || 0;
    const rightTime = new Date(right.detected_at || right.created_at).getTime() || 0;
    return (leftTime - rightTime) * direction;
  });
  return events;
}

async function loadSelectedSession() {
  const sessionId = els.sessionSelect.value;
  if (!sessionId || !currentUser) {
    selectedFrameMetrics = [];
    drawAnalyticsGraph();
    return;
  }
  try {
    selectedFrameMetrics = await apiFetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}/frames`);
    drawAnalyticsGraph();
  } catch (error) {
    selectedFrameMetrics = [];
    drawAnalyticsGraph();
    els.sessionTable.replaceChildren(makeTableMessage(error.message, 9));
  }
}

function drawAnalyticsGraph() {
  const canvas = els.analyticsGraph;
  if (!canvas || canvas.closest('[hidden]')) return;
  const width = Math.max(280, canvas.clientWidth || 280);
  const height = 250;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--line');
  ctx.lineWidth = 1;
  for (let y = 35; y < height - 20; y += 42) {
    ctx.beginPath();
    ctx.moveTo(32, y);
    ctx.lineTo(width - 12, y);
    ctx.stroke();
  }
  if (!selectedFrameMetrics.length) {
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-dim');
    ctx.font = '12px sans-serif';
    ctx.fillText('Select a session with saved samples to view graph analysis.', 16, height / 2);
    return;
  }
  const series = [
    { key: 'mean_magnitude', color: '#28c998', scale: Math.max(1, ...selectedFrameMetrics.map(row => Number(row.mean_magnitude || 0))) },
    { key: 'motion_std', color: '#48a7eb', scale: Math.max(1, ...selectedFrameMetrics.map(row => Number(row.motion_std || 0))) },
    { key: 'people_count', color: '#f0a849', scale: Math.max(1, ...selectedFrameMetrics.map(row => Number(row.people_count || 0))) },
  ];
  series.forEach(line => {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    selectedFrameMetrics.forEach((row, index) => {
      const x = 34 + (selectedFrameMetrics.length < 2 ? 0 : index * (width - 48) / (selectedFrameMetrics.length - 1));
      const value = Number(row[line.key] || 0);
      const y = height - 24 - (value / line.scale) * (height - 62);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
}

async function loadAuthorizedUsers() {
  if (!currentUser || currentUser.role !== 'admin') return;
  try {
    const users = await apiFetch('/api/auth/admin/users');
    els.authorizedUsers.replaceChildren();
    users.forEach(user => {
      const row = document.createElement('div');
      row.className = 'authorized-user';
      const identity = document.createElement('span');
      identity.textContent = user.email;
      const roleSelect = document.createElement('select');
      roleSelect.className = 'text-input admin-role-select';
      roleSelect.setAttribute('aria-label', `Role for ${user.email}`);
      roleSelect.dataset.roleFor = user.email;
      roleSelect.add(new Option('User', 'user'));
      roleSelect.add(new Option('Admin', 'admin'));
      roleSelect.value = user.role;
      roleSelect.disabled = user.protected;
      const updateButton = document.createElement('button');
      updateButton.type = 'button';
      updateButton.className = 'text-button';
      updateButton.dataset.action = 'update-role';
      updateButton.dataset.email = user.email;
      updateButton.textContent = 'Save role';
      updateButton.disabled = user.protected;
      const revokeButton = document.createElement('button');
      revokeButton.type = 'button';
      revokeButton.className = 'text-button danger-button';
      revokeButton.dataset.action = 'revoke';
      revokeButton.dataset.email = user.email;
      revokeButton.textContent = 'Revoke access';
      revokeButton.disabled = user.protected;
      row.append(identity, roleSelect, updateButton, revokeButton);
      els.authorizedUsers.append(row);
    });
    if (!users.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No authorized accounts yet.';
      els.authorizedUsers.append(empty);
    }
  } catch (error) {
    els.authorizedUsers.textContent = error.message;
  }
}

async function addAuthorizedUser(event) {
  event.preventDefault();
  els.adminMessage.textContent = '';
  try {
    await apiFetch('/api/auth/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: els.authorizedEmail.value, role: els.authorizedRole.value }),
    });
    const email = els.authorizedEmail.value.trim();
    els.authorizedEmail.value = '';
    els.authorizedRole.value = 'user';
    els.adminMessage.textContent = `Authorized ${email}. They can sign in with that verified Google email.`;
    await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
  } catch (error) {
    els.adminMessage.textContent = error.message;
  }
}

async function manageAuthorizedUser(event) {
  const button = event.target.closest('button[data-email][data-action]');
  if (!button) return;
  try {
    if (button.dataset.action === 'update-role') {
      const select = button.parentElement.querySelector('select[data-role-for]');
      if (!select) throw new Error('Could not read the selected account role.');
      const result = await apiFetch(`/api/auth/admin/users/${encodeURIComponent(button.dataset.email)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: select.value }),
      });
      els.adminMessage.textContent = result.unchanged
        ? `${button.dataset.email} already has the selected role.`
        : `Updated the role for ${button.dataset.email}.`;
    } else if (button.dataset.action === 'revoke') {
      if (!window.confirm(`Revoke access for ${button.dataset.email}?`)) return;
      await apiFetch(`/api/auth/admin/users/${encodeURIComponent(button.dataset.email)}`, { method: 'DELETE' });
      els.adminMessage.textContent = `Access revoked for ${button.dataset.email}.`;
    } else {
      return;
    }
    await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
  } catch (error) {
    els.adminMessage.textContent = error.message;
  }
}

async function loadAdminAudit() {
  if (!currentUser || currentUser.role !== 'admin') return;
  try {
    const records = await apiFetch('/api/admin/audit');
    els.adminAuditBody.replaceChildren();
    if (!records.length) {
      els.adminAuditBody.append(makeTableMessage('No admin changes recorded yet.', 5));
      return;
    }
    records.forEach(record => {
      const row = document.createElement('tr');
      const details = JSON.stringify(record.changes || {});
      [
        new Date(record.created_at).toLocaleString(),
        record.actor_email,
        `${record.entity_type}: ${record.entity_id}`,
        record.action.replace(/_/g, ' '),
        details,
      ].forEach((value, index) => {
        const cell = document.createElement('td');
        cell.textContent = value == null ? '—' : String(value);
        if (index === 4) {
          cell.className = 'audit-details';
          cell.title = cell.textContent;
        }
        row.append(cell);
      });
      els.adminAuditBody.append(row);
    });
  } catch (error) {
    els.adminAuditBody.replaceChildren(makeTableMessage(error.message, 5));
  }
}

function handleSessionTableAction(event) {
  const button = event.target.closest('button[data-action][data-session-id]');
  if (!button || !currentUser || currentUser.role !== 'admin') return;
  const sessionId = button.dataset.sessionId;
  const session = savedSessions.find(item => item.id === sessionId);
  if (!session) return;
  if (button.dataset.action === 'edit-note') {
    els.sessionNoteForm.dataset.sessionId = sessionId;
    els.sessionNoteInput.value = session.admin_note || '';
    els.sessionNoteMessage.textContent = '';
    els.sessionNoteDialog.showModal();
  } else if (button.dataset.action === 'delete-session') {
    const confirmed = window.confirm(
      'Permanently delete this session and its frame metrics and anomaly events? Admin change history will be retained.',
    );
    if (confirmed) deleteSession(sessionId);
  }
}

async function saveSessionNote(event) {
  event.preventDefault();
  const sessionId = els.sessionNoteForm.dataset.sessionId;
  if (!sessionId) return;
  try {
    const result = await apiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ admin_note: els.sessionNoteInput.value }),
    });
    const session = savedSessions.find(item => item.id === sessionId);
    if (session) session.admin_note = result.session.admin_note;
    renderSessionHistory();
    els.sessionNoteDialog.close();
    els.sessionAdminMessage.textContent = result.unchanged
      ? 'Session note is unchanged.'
      : 'Session note saved and added to the change history.';
    await loadAdminAudit();
  } catch (error) {
    els.sessionNoteMessage.textContent = error.message;
  }
}

async function deleteSession(sessionId) {
  try {
    await apiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    els.sessionAdminMessage.textContent = 'Session and its frame metrics and anomaly events were deleted.';
    await Promise.all([loadAnalytics(), loadAdminAudit()]);
  } catch (error) {
    els.sessionAdminMessage.textContent = error.message;
  }
}

setInterval(() => {
  if (!monitoringStartedAt) return;
  const elapsed = Math.floor((Date.now() - monitoringStartedAt) / 1000);
  const hours = String(Math.floor(elapsed / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0');
  const seconds = String(elapsed % 60).padStart(2, '0');
  els.monitorDuration.textContent = `${hours}:${minutes}:${seconds}`;
}, 1000);
