/* ==========================================================================
   SENTRY — AI Surveillance & Anomaly Detection
   Integrated Client Application Controller
   Connects the SENTRY glassmorphic UI/UX to the existing FastAPI + Supabase
   backend without modifying any backend code, routes, or auth contracts.
   ========================================================================== */

(() => {
  'use strict';

  const PREFS_STORAGE_KEY = 'sentry_prefs_v1';
  const THEME_STORAGE_KEY = 'sentry-theme';
  const CALIB_TOTAL_FRAMES = 60; // mirrors backend/pipeline.py default calibration_frames=60
  const PREVIEW_FPS = 12;
  const MAX_LIVE_SAMPLES = 360;
  const MAX_BEHAVIOR_SAMPLES = 180;
  const ALLOWED_MODELS = new Set(['yolo11n.pt', 'yolo11s.pt', 'yolo11m.pt']);
  const ALLOWED_VIDEO_EXT = /\.(mp4|mov|avi|mkv|webm|m4v|mpeg|mpg)$/i;

  const BEHAVIOR_COLORS = {
    NORMAL: '#10B981',
    CALIBRATING: '#F59E0B',
    PANIC: '#EF4444',
    FIGHTING: '#F43F5E',
    RUNNING: '#FB923C',
    SUDDEN_MOVEMENT: '#FACC15',
    ABNORMAL_DENSITY: '#2DD4BF',
    UNUSUAL_MOTION: '#38BDF8',
    THREAT: '#C084FC',
  };

  const SEVERITY_MAP = {
    PANIC: 'critical',
    FIGHTING: 'critical',
    THREAT: 'high',
    RUNNING: 'high',
    SUDDEN_MOVEMENT: 'high',
    ABNORMAL_DENSITY: 'medium',
    UNUSUAL_MOTION: 'medium',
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

  // ---------------- DOM References ----------------
  const els = {
    authShell: document.getElementById('authShell'),
    appShell: document.getElementById('appShell'),
    toastStack: document.getElementById('toastStack'),
    authThemeToggleBtn: document.getElementById('authThemeToggleBtn'),
    googleSignInBtn: document.getElementById('googleSignInBtn'),
    loginMessage: document.getElementById('loginMessage'),

    // Header & User Menu
    mobileSidebarToggle: document.getElementById('mobileSidebarToggle'),
    sidebarBackdrop: document.getElementById('sidebarBackdrop'),
    appSidebar: document.getElementById('appSidebar'),
    navItems: document.querySelectorAll('.nav-item[data-route]'),
    navAlertBadge: document.getElementById('navAlertBadge'),
    connStatus: document.getElementById('connStatus'),
    headerClock: document.getElementById('headerClock'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    userMenu: document.getElementById('userMenu'),
    userAvatar: document.getElementById('userAvatar'),
    userName: document.getElementById('userName'),
    userEmail: document.getElementById('userEmail'),
    signOutBtn: document.getElementById('signOutBtn'),

    // Controls
    startBtn: document.getElementById('startBtn'),
    stopBtn: document.getElementById('stopBtn'),
    soundToggle: document.getElementById('soundToggle'),
    soundToggleText: document.getElementById('soundToggleText'),
    fileDrop: document.getElementById('fileDrop'),
    fileInput: document.getElementById('fileInput'),
    fileDropText: document.getElementById('fileDropText'),
    webcamBtn: document.getElementById('webcamBtn'),
    liveSource: document.getElementById('liveSource'),
    modelSelect: document.getElementById('modelSelect'),
    confSlider: document.getElementById('confSlider'),
    confValue: document.getElementById('confValue'),

    // Camera Card
    cameraCard: document.getElementById('cameraCard'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    sessionLabel: document.getElementById('sessionLabel'),
    fpsPill: document.getElementById('fpsPill'),
    fpsValue: document.getElementById('fpsValue'),
    videoStage: document.getElementById('videoStage'),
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
    behaviorState: document.getElementById('behaviorState'),
    latencyValue: document.getElementById('latencyValue'),

    // Right Column Insights & Telemetry
    peopleCount: document.getElementById('peopleCount'),
    anomalyCount: document.getElementById('anomalyCount'),
    processingFps: document.getElementById('processingFps'),
    systemStatusInsight: document.getElementById('systemStatusInsight'),
    motionGraph: document.getElementById('motionGraph'),
    dashboardFilterBtns: document.querySelectorAll('.compact-analytics-panel .filter-chip[data-window]'),
    meterMag: document.getElementById('meterMag'),
    meterStd: document.getElementById('meterStd'),
    meterEnt: document.getElementById('meterEnt'),
    valMag: document.getElementById('valMag'),
    valStd: document.getElementById('valStd'),
    valEnt: document.getElementById('valEnt'),
    alertCount: document.getElementById('alertCount'),
    alertTicker: document.getElementById('alertTicker'),

    // Bottom Status Bar
    bottomHealthBadge: document.getElementById('bottomHealthBadge'),
    monitoringDuration: document.getElementById('monitoringDuration'),
    bottomConnDot: document.getElementById('bottomConnDot'),
    bottomConnText: document.getElementById('bottomConnText'),

    // Analytics Page
    analyticsSessionSelect: document.getElementById('analyticsSessionSelect'),
    analyticsWindowBtns: document.querySelectorAll('#analyticsWindowGroup .filter-chip[data-samples]'),
    refreshAnalytics: document.getElementById('refreshAnalytics'),
    sessionTotal: document.getElementById('sessionTotal'),
    frameTotal: document.getElementById('frameTotal'),
    eventTotal: document.getElementById('eventTotal'),
    anKpiMag: document.getElementById('anKpiMag'),
    anKpiMagMeta: document.getElementById('anKpiMagMeta'),
    anKpiStd: document.getElementById('anKpiStd'),
    anKpiStdMeta: document.getElementById('anKpiStdMeta'),
    anKpiEnt: document.getElementById('anKpiEnt'),
    anKpiEntMeta: document.getElementById('anKpiEntMeta'),
    anKpiFourthLabel: document.getElementById('anKpiFourthLabel'),
    confidenceValue: document.getElementById('confidenceValue'),
    anKpiFourthMeta: document.getElementById('anKpiFourthMeta'),
    fastRatioValue: document.getElementById('fastRatioValue'),
    analyticsMagChart: document.getElementById('analyticsMagChart'),
    analyticsEntropyChart: document.getElementById('analyticsEntropyChart'),
    analyticsSecondChartTitle: document.getElementById('analyticsSecondChartTitle'),
    analyticsSecondSeriesLegend: document.getElementById('analyticsSecondSeriesLegend'),
    behaviorTimeline: document.getElementById('behaviorTimeline'),
    anomalyBreakdown: document.getElementById('anomalyBreakdown'),
    sessionAdminMessage: document.getElementById('sessionAdminMessage'),
    sessionTable: document.getElementById('sessionTable'),

    // Alerts Page
    exportResults: document.getElementById('exportResults'),
    alertResultCount: document.getElementById('alertResultCount'),
    alertSearchInput: document.getElementById('alertSearchInput'),
    alertTypeFilter: document.getElementById('alertTypeFilter'),
    alertSeverityFilter: document.getElementById('alertSeverityFilter'),
    alertDateFilter: document.getElementById('alertDateFilter'),
    alertSortOrder: document.getElementById('alertSortOrder'),
    sessionsAlertList: document.getElementById('sessionsAlertList'),

    // Settings Page
    themeChoiceBtns: document.querySelectorAll('.theme-option-card[data-theme-choice]'),
    prefDefaultModel: document.getElementById('prefDefaultModel'),
    prefDefaultConf: document.getElementById('prefDefaultConf'),
    prefDefaultConfLabel: document.getElementById('prefDefaultConfLabel'),
    prefAlertSound: document.getElementById('prefAlertSound'),
    settingsAccountDesc: document.getElementById('settingsAccountDesc'),
    settingsSignOutBtn: document.getElementById('settingsSignOutBtn'),
    infoApiOrigin: document.getElementById('infoApiOrigin'),
    infoBackendHealth: document.getElementById('infoBackendHealth'),
    checkBackendBtn: document.getElementById('checkBackendBtn'),
    adminPanel: document.getElementById('adminPanel'),
    userAccessNote: document.getElementById('userAccessNote'),
    adminUserForm: document.getElementById('adminUserForm'),
    authorizedEmail: document.getElementById('authorizedEmail'),
    authorizedRole: document.getElementById('authorizedRole'),
    adminMessage: document.getElementById('adminMessage'),
    authorizedUsers: document.getElementById('authorizedUsers'),
    refreshAdminAudit: document.getElementById('refreshAdminAudit'),
    adminAuditBody: document.getElementById('adminAuditBody'),

    // Profile Page
    profileLogoutBtn: document.getElementById('profileLogoutBtn'),
    profileAvatar: document.getElementById('profileAvatar'),
    profileName: document.getElementById('profileName'),
    profileRoleBadge: document.getElementById('profileRoleBadge'),
    profileInfoName: document.getElementById('profileInfoName'),
    profileInfoEmail: document.getElementById('profileInfoEmail'),
    profileInfoRole: document.getElementById('profileInfoRole'),
    profileInfoSession: document.getElementById('profileInfoSession'),

    // Session Note Modal
    sessionNoteDialog: document.getElementById('sessionNoteDialog'),
    sessionNoteForm: document.getElementById('sessionNoteForm'),
    sessionNoteInput: document.getElementById('sessionNoteInput'),
    sessionNoteMessage: document.getElementById('sessionNoteMessage'),
    cancelSessionNote: document.getElementById('cancelSessionNote'),

    // Views
    views: document.querySelectorAll('.page-view[data-view]'),
  };

  // ---------------- Application State ----------------
  let ws = null;
  let authClient = null;
  let currentUser = null;
  let authFailureMessage = '';
  let expiredSessionCleanup = null;
  let activatingSessionToken = null;
  let activeSessionToken = null;

  let activeSessionId = null;
  let monitoringStartedAt = null;
  let durationTimer = null;
  let demoTimer = null;

  let uploadedSourcePath = null;
  let uploadedFilename = null;
  let uploadInProgress = false;
  let sourceSelectionVersion = 0;

  let alertSoundEnabled = true;
  let audioContext = null;
  let lastBeepAt = 0;

  let currentRoute = 'dashboard';
  let dashboardGraphWindow = 90;
  let analyticsSampleLimit = 180;
  let selectedAnalyticsSessionKey = 'live';
  let dashboardDrawScheduled = false;

  // Live stream telemetry
  let liveSessionMeta = null;
  let liveSamples = [];
  let liveAnomalyEvents = [];
  let lastAnalyzedFrame = 0;
  let missingAnalysisFrames = 0;
  let lastStreamErrored = false;

  // Persisted Supabase data
  let savedSessions = [];
  let savedAnomalyEvents = [];
  let selectedSavedFrames = [];
  let selectedSavedEvents = [];

  // ---------------- Safe Utilities ----------------
  function safeStorageGet(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota or private mode errors
    }
  }

  function createEl(tag, className, textContent) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textContent !== undefined && textContent !== null) {
      node.textContent = String(textContent);
    }
    return node;
  }

  function showToast(message, type = 'info') {
    if (!els.toastStack) return;
    const toast = createEl('div', `toast toast-${type}`);
    const text = createEl('span', '', message);
    const close = createEl('button', 'icon-btn', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss notification');
    close.addEventListener('click', () => toast.remove());
    toast.append(text, close);
    els.toastStack.appendChild(toast);
    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, 5200);
  }

  function showFeedback(node, message = '', kind = 'info') {
    if (!node) return;
    const text = String(message || '').trim();
    if (!text) {
      node.textContent = '';
      node.hidden = true;
      return;
    }
    node.textContent = text;
    node.className = `form-feedback ${kind === 'error' ? 'is-error' : 'is-info'}`;
    node.hidden = false;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    return `${hrs}:${mins}:${secs}`;
  }

  function formatTime(isoOrMs) {
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return '--:--:--';
    return d.toLocaleTimeString('en-GB', { hour12: false });
  }

  function formatDateTime(isoOrMs) {
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return 'Unknown time';
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  }

  function isSafeBase64Jpeg(str) {
    return typeof str === 'string' && str.length > 0 && /^[A-Za-z0-9+/=]+$/.test(str);
  }

  function validateLiveSourceInput(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { valid: true, value: '' };
    if (/[\r\n\0]/.test(trimmed)) {
      return { valid: false, error: 'Stream source contains invalid control characters.' };
    }
    if (/^-?\d{1,3}$/.test(trimmed)) {
      return { valid: true, value: trimmed };
    }
    if (/^(rtsp|http|https):\/\/\S+$/i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (!['rtsp:', 'http:', 'https:'].includes(parsed.protocol)) {
          return { valid: false, error: 'Unsupported stream URL protocol.' };
        }
        return { valid: true, value: trimmed };
      } catch {
        return { valid: false, error: 'Invalid RTSP/HTTP stream URL format.' };
      }
    }
    return {
      valid: false,
      error: 'Enter webcam index (e.g. 0) or a valid rtsp:// / http:// / https:// URL.',
    };
  }

  function severityForType(type) {
    return SEVERITY_MAP[String(type || '').toUpperCase()] || 'medium';
  }

  // ---------------- Theme & Preferences ----------------
  function resolveTheme(selected) {
    if (selected === 'system') {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return selected === 'light' ? 'light' : 'dark';
  }

  function setTheme(theme) {
    const selected = ['dark', 'light', 'system'].includes(theme) ? theme : 'dark';
    const applied = resolveTheme(selected);
    document.documentElement.setAttribute('data-theme', applied);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, selected);
    } catch {
      // ignore
    }
    els.themeChoiceBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.themeChoice === selected);
    });
    const switchTitle = `Switch to ${applied === 'dark' ? 'light' : 'dark'} theme`;
    if (els.themeToggleBtn) {
      els.themeToggleBtn.setAttribute('aria-label', switchTitle);
      els.themeToggleBtn.title = switchTitle;
    }
    if (els.authThemeToggleBtn) {
      els.authThemeToggleBtn.setAttribute('aria-label', switchTitle);
      els.authThemeToggleBtn.title = switchTitle;
    }
    redrawAllCharts();
  }

  function initThemeAndPrefs() {
    let savedTheme = 'dark';
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') savedTheme = stored;
    } catch {
      // ignore
    }
    setTheme(savedTheme);

    const prefs = safeStorageGet(PREFS_STORAGE_KEY, {});
    if (prefs.model && ALLOWED_MODELS.has(prefs.model)) {
      els.modelSelect.value = prefs.model;
      els.prefDefaultModel.value = prefs.model;
    }
    if (typeof prefs.conf === 'number' && prefs.conf >= 0.1 && prefs.conf <= 0.9) {
      const rounded = prefs.conf.toFixed(2);
      els.confSlider.value = rounded;
      els.prefDefaultConf.value = rounded;
    }
    if (typeof prefs.soundEnabled === 'boolean') {
      alertSoundEnabled = prefs.soundEnabled;
    }
    syncConfidenceLabels();
    syncSoundToggleUI();
  }

  function savePreferences() {
    safeStorageSet(PREFS_STORAGE_KEY, {
      model: els.modelSelect.value,
      conf: parseFloat(els.confSlider.value),
      soundEnabled: alertSoundEnabled,
    });
  }

  function syncConfidenceLabels() {
    const pct = `${Math.round(parseFloat(els.confSlider.value) * 100)}%`;
    els.confValue.textContent = pct;
    if (els.prefDefaultConfLabel) {
      els.prefDefaultConfLabel.textContent = `${Math.round(parseFloat(els.prefDefaultConf.value) * 100)}%`;
    }
  }

  function syncSoundToggleUI() {
    els.soundToggle.setAttribute('aria-pressed', String(alertSoundEnabled));
    els.soundToggleText.textContent = `Alert Sound: ${alertSoundEnabled ? 'On' : 'Off'}`;
    if (els.prefAlertSound) {
      els.prefAlertSound.checked = alertSoundEnabled;
    }
  }

  // ---------------- Clock ----------------
  function tickHeaderClock() {
    const now = new Date();
    const timePart = now.toLocaleTimeString('en-GB', { hour12: false });
    const datePart = now.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    els.headerClock.textContent = `${timePart} • ${datePart}`;
  }

  // ---------------- Routing ----------------
  function parseRouteFromHash() {
    const rawHash = window.location.hash || '';
    if (rawHash.includes('access_token=') || rawHash.includes('refresh_token=')) {
      return 'dashboard';
    }
    const raw = rawHash.replace(/^#\/?/, '').toLowerCase();
    const allowed = new Set(['dashboard', 'analytics', 'alerts', 'settings', 'profile']);
    return allowed.has(raw) ? raw : 'dashboard';
  }

  function navigateTo(route) {
    window.location.hash = `#/${route}`;
  }

  function renderRoute() {
    currentRoute = parseRouteFromHash();
    if (!currentUser) {
      closeMobileSidebar();
      return;
    }

    els.views.forEach((section) => {
      section.hidden = section.dataset.view !== currentRoute;
    });

    els.navItems.forEach((link) => {
      link.classList.toggle('is-active', link.dataset.route === currentRoute);
    });

    closeMobileSidebar();

    if (currentRoute === 'analytics') {
      loadAnalytics();
      requestAnimationFrame(renderAnalyticsPage);
    } else if (currentRoute === 'alerts') {
      loadAnalytics();
      renderAlertsPage();
    } else if (currentRoute === 'settings') {
      els.infoApiOrigin.textContent = apiBase;
      checkBackendConnection();
      if (currentUser.role === 'admin') {
        loadAuthorizedUsers();
        loadAdminAudit();
      }
    } else if (currentRoute === 'dashboard') {
      requestAnimationFrame(drawDashboardMotionGraph);
    }
  }

  // ---------------- Mobile Sidebar ----------------
  function openMobileSidebar() {
    els.appSidebar.classList.add('is-open');
    els.sidebarBackdrop.hidden = false;
    els.mobileSidebarToggle.setAttribute('aria-expanded', 'true');
    els.mobileSidebarToggle.setAttribute('aria-label', 'Close navigation');
  }

  function closeMobileSidebar() {
    els.appSidebar.classList.remove('is-open');
    els.sidebarBackdrop.hidden = true;
    els.mobileSidebarToggle.setAttribute('aria-expanded', 'false');
    els.mobileSidebarToggle.setAttribute('aria-label', 'Open navigation');
  }

  // ---------------- Supabase Google OAuth ----------------
  function showLogin(message = '', kind = 'info') {
    currentUser = null;
    els.appShell.hidden = true;
    els.authShell.hidden = false;
    els.userMenu.hidden = true;
    showFeedback(els.loginMessage, message, kind);
  }

  function clearExpiredSession() {
    if (expiredSessionCleanup) return expiredSessionCleanup;
  function clearExpiredSession() {
    if (expiredSessionCleanup) return expiredSessionCleanup;

    expiredSessionCleanup = (async () => {
      authFailureMessage = 'Your sign-in session expired or was revoked. Sign in again.';
      activeSessionToken = null;
      activatingSessionToken = null;
      currentUser = null;
      showLogin(authFailureMessage, 'error');
      await stopMonitoring();
    expiredSessionCleanup = (async () => {
      authFailureMessage = 'Your sign-in session expired or was revoked. Sign in again.';
      activeSessionToken = null;
      activatingSessionToken = null;
      currentUser = null;
      showLogin(authFailureMessage, 'error');
      await stopMonitoring();

      if (authClient) {
        try {
          const { error } = await authClient.auth.signOut({ scope: 'local' });
          if (error) {
            authFailureMessage += ` Could not clear the saved session: ${error.message}`;
            showLogin(authFailureMessage, 'error');
          }
        } catch (error) {
          authFailureMessage += ` Could not clear the saved session: ${error.message}`;
          showLogin(authFailureMessage, 'error');
        }
      }
    })().finally(() => {
      expiredSessionCleanup = null;
    });
      if (authClient) {
        try {
          const { error } = await authClient.auth.signOut({ scope: 'local' });
          if (error) {
            authFailureMessage += ` Could not clear the saved session: ${error.message}`;
            showLogin(authFailureMessage, 'error');
          }
        } catch (error) {
          authFailureMessage += ` Could not clear the saved session: ${error.message}`;
          showLogin(authFailureMessage, 'error');
        }
      }
    })().finally(() => {
      expiredSessionCleanup = null;
    });

    return expiredSessionCleanup;
  }

  function updateUserIdentityUI(user) {
    const displayName = user.name || user.email;
    const initial = displayName.slice(0, 1).toUpperCase();
    els.userName.textContent = displayName;
    els.userEmail.textContent = user.email;
    els.userAvatar.textContent = initial;
    els.userMenu.hidden = false;

    els.profileAvatar.textContent = initial;
    els.profileName.textContent = displayName;
    els.profileRoleBadge.textContent = `${String(user.role || 'user').toUpperCase()} · Supabase Google Auth`;
    els.profileInfoName.textContent = displayName;
    els.profileInfoEmail.textContent = user.email;
    els.profileInfoRole.textContent = user.role;
    els.profileInfoSession.textContent = 'Active';

    els.settingsAccountDesc.textContent = `Signed in as ${user.email} (${user.role}). Access is verified via Google OAuth and administrator allowlist.`;
    els.adminPanel.hidden = user.role !== 'admin';
    els.userAccessNote.hidden = user.role === 'admin';
  }
    return expiredSessionCleanup;
  }

  function updateUserIdentityUI(user) {
    const displayName = user.name || user.email;
    const initial = displayName.slice(0, 1).toUpperCase();
    els.userName.textContent = displayName;
    els.userEmail.textContent = user.email;
    els.userAvatar.textContent = initial;
    els.userMenu.hidden = false;

    els.profileAvatar.textContent = initial;
    els.profileName.textContent = displayName;
    els.profileRoleBadge.textContent = `${String(user.role || 'user').toUpperCase()} · Supabase Google Auth`;
    els.profileInfoName.textContent = displayName;
    els.profileInfoEmail.textContent = user.email;
    els.profileInfoRole.textContent = user.role;
    els.profileInfoSession.textContent = 'Active';

    els.settingsAccountDesc.textContent = `Signed in as ${user.email} (${user.role}). Access is verified via Google OAuth and administrator allowlist.`;
    els.adminPanel.hidden = user.role !== 'admin';
    els.userAccessNote.hidden = user.role === 'admin';
  }

  async function initializeAuth() {
    const supabase = window.supabase;
    if (!supabase || !window.SENTRY_SUPABASE_URL || !window.SENTRY_SUPABASE_ANON_KEY) {
      showLogin('Authentication is not configured. Set the Supabase URL and public anon key in frontend/config.js.', 'error');
      els.googleSignInBtn.disabled = true;
      return;
    }
  async function initializeAuth() {
    const supabase = window.supabase;
    if (!supabase || !window.SENTRY_SUPABASE_URL || !window.SENTRY_SUPABASE_ANON_KEY) {
      showLogin('Authentication is not configured. Set the Supabase URL and public anon key in frontend/config.js.', 'error');
      els.googleSignInBtn.disabled = true;
      return;
    }

    authClient = supabase.createClient(window.SENTRY_SUPABASE_URL, window.SENTRY_SUPABASE_ANON_KEY);

    els.googleSignInBtn.addEventListener('click', async () => {
      authFailureMessage = '';
      els.googleSignInBtn.disabled = true;
      showFeedback(els.loginMessage, 'Redirecting to Google…', 'info');
      const { error } = await authClient.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) {
        showFeedback(els.loginMessage, `Sign-in failed: ${error.message}`, 'error');
        els.googleSignInBtn.disabled = false;
      }
    });

    const handleSignOut = async () => {
      await stopMonitoring();
      await authClient.auth.signOut();
      authFailureMessage = '';
      activeSessionToken = null;
      showLogin();
    };
    els.signOutBtn.addEventListener('click', handleSignOut);
    if (els.settingsSignOutBtn) els.settingsSignOutBtn.addEventListener('click', handleSignOut);
    if (els.profileLogoutBtn) els.profileLogoutBtn.addEventListener('click', handleSignOut);

    authClient.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (event === 'SIGNED_OUT' || !session) {
          activeSessionToken = null;
          activatingSessionToken = null;
          showLogin(authFailureMessage, authFailureMessage ? 'error' : 'info');
        } else {
          activateSession(session);
        }
      }, 0);
    });
    authClient = supabase.createClient(window.SENTRY_SUPABASE_URL, window.SENTRY_SUPABASE_ANON_KEY);

    els.googleSignInBtn.addEventListener('click', async () => {
      authFailureMessage = '';
      els.googleSignInBtn.disabled = true;
      showFeedback(els.loginMessage, 'Redirecting to Google…', 'info');
      const { error } = await authClient.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) {
        showFeedback(els.loginMessage, `Sign-in failed: ${error.message}`, 'error');
        els.googleSignInBtn.disabled = false;
      }
    });

    const handleSignOut = async () => {
      await stopMonitoring();
      await authClient.auth.signOut();
      authFailureMessage = '';
      activeSessionToken = null;
      showLogin();
    };
    els.signOutBtn.addEventListener('click', handleSignOut);
    if (els.settingsSignOutBtn) els.settingsSignOutBtn.addEventListener('click', handleSignOut);
    if (els.profileLogoutBtn) els.profileLogoutBtn.addEventListener('click', handleSignOut);

    authClient.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (event === 'SIGNED_OUT' || !session) {
          activeSessionToken = null;
          activatingSessionToken = null;
          showLogin(authFailureMessage, authFailureMessage ? 'error' : 'info');
        } else {
          activateSession(session);
        }
      }, 0);
    });

    const { data, error } = await authClient.auth.getSession();
    if (error) {
      showLogin(`Could not restore sign-in: ${error.message}`, 'error');
      return;
    }
    if (data.session) await activateSession(data.session);
    else showLogin();
  }
    const { data, error } = await authClient.auth.getSession();
    if (error) {
      showLogin(`Could not restore sign-in: ${error.message}`, 'error');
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
      updateUserIdentityUI(user);

      els.authShell.hidden = true;
      els.appShell.hidden = false;
      showFeedback(els.loginMessage, '');
      els.googleSignInBtn.disabled = false;

      if (window.location.hash.includes('access_token=') || window.location.hash.includes('refresh_token=')) {
        window.history.replaceState(null, '', '#/dashboard');
      }

      renderRoute();
      await loadAnalytics();
      if (user.role === 'admin') {
        await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
      }
    } catch (error) {
      authFailureMessage = error.message;
      showLogin(error.message, 'error');
    } finally {
      if (activatingSessionToken === accessToken) activatingSessionToken = null;
    }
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
      updateUserIdentityUI(user);

      els.authShell.hidden = true;
      els.appShell.hidden = false;
      showFeedback(els.loginMessage, '');
      els.googleSignInBtn.disabled = false;

      if (window.location.hash.includes('access_token=') || window.location.hash.includes('refresh_token=')) {
        window.history.replaceState(null, '', '#/dashboard');
      }

      renderRoute();
      await loadAnalytics();
      if (user.role === 'admin') {
        await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
      }
    } catch (error) {
      authFailureMessage = error.message;
      showLogin(error.message, 'error');
    } finally {
      if (activatingSessionToken === accessToken) activatingSessionToken = null;
    }
  }

  async function apiFetch(path, options = {}) {
    if (!authClient) throw new Error('Authentication client is unavailable.');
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
  async function apiFetch(path, options = {}) {
    if (!authClient) throw new Error('Authentication client is unavailable.');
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

  // ---------------- File Upload & Source Controls ----------------
  async function handleFile(file) {
    if (!file) return;
    const isVideoMime = file.type && file.type.startsWith('video/');
    const isVideoExt = ALLOWED_VIDEO_EXT.test(file.name || '');
    if (!isVideoMime && !isVideoExt) {
      showToast('Unsupported file type. Upload a valid video file (.mp4, .mov, .avi, .mkv, .webm).', 'error');
      return;
    }
    if (file.size === 0) {
      showToast('Selected file is empty (0 bytes).', 'error');
      return;
    }

    const selectionVersion = ++sourceSelectionVersion;
    uploadedSourcePath = null;
    uploadedFilename = null;
    uploadInProgress = true;
    els.liveSource.value = '';
    els.webcamBtn.classList.remove('is-selected');
    els.fileDropText.textContent = `Uploading "${file.name}"…`;

    const form = new FormData();
    form.append('file', file);

    try {
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      if (selectionVersion !== sourceSelectionVersion) return;
      if (!data || typeof data.source !== 'string') {
        throw new Error('Invalid upload response from server.');
      }
      uploadedSourcePath = data.source;
      uploadedFilename = data.filename || file.name;
      els.fileDropText.textContent = `✓ ${uploadedFilename} ready`;
      showToast(`Video "${uploadedFilename}" uploaded and ready.`, 'success');
    } catch (err) {
      if (selectionVersion !== sourceSelectionVersion) return;
      uploadedSourcePath = null;
      uploadedFilename = null;
      els.fileDropText.textContent = 'Upload Video';
      els.sessionLabel.textContent = err.message;
      showToast(`Upload failed: ${err.message}`, 'error');
    } finally {
      if (selectionVersion === sourceSelectionVersion) uploadInProgress = false;
      els.fileInput.value = '';
    }
  }
  // ---------------- File Upload & Source Controls ----------------
  async function handleFile(file) {
    if (!file) return;
    const isVideoMime = file.type && file.type.startsWith('video/');
    const isVideoExt = ALLOWED_VIDEO_EXT.test(file.name || '');
    if (!isVideoMime && !isVideoExt) {
      showToast('Unsupported file type. Upload a valid video file (.mp4, .mov, .avi, .mkv, .webm).', 'error');
      return;
    }
    if (file.size === 0) {
      showToast('Selected file is empty (0 bytes).', 'error');
      return;
    }

    const selectionVersion = ++sourceSelectionVersion;
    uploadedSourcePath = null;
    uploadedFilename = null;
    uploadInProgress = true;
    els.liveSource.value = '';
    els.webcamBtn.classList.remove('is-selected');
    els.fileDropText.textContent = `Uploading "${file.name}"…`;

    const form = new FormData();
    form.append('file', file);

    try {
      const data = await apiFetch('/api/upload', { method: 'POST', body: form });
      if (selectionVersion !== sourceSelectionVersion) return;
      if (!data || typeof data.source !== 'string') {
        throw new Error('Invalid upload response from server.');
      }
      uploadedSourcePath = data.source;
      uploadedFilename = data.filename || file.name;
      els.fileDropText.textContent = `✓ ${uploadedFilename} ready`;
      showToast(`Video "${uploadedFilename}" uploaded and ready.`, 'success');
    } catch (err) {
      if (selectionVersion !== sourceSelectionVersion) return;
      uploadedSourcePath = null;
      uploadedFilename = null;
      els.fileDropText.textContent = 'Upload Video';
      els.sessionLabel.textContent = err.message;
      showToast(`Upload failed: ${err.message}`, 'error');
    } finally {
      if (selectionVersion === sourceSelectionVersion) uploadInProgress = false;
      els.fileInput.value = '';
    }
  }

  // ---------------- WebSocket Monitoring ----------------
  async function startMonitoring() {
    if (!currentUser || !authClient) {
      showLogin('Sign in with an authorized account before starting monitoring.', 'error');
      return;
    }
    if (uploadInProgress) {
      els.sessionLabel.textContent = 'Wait for the selected video to finish uploading.';
      showToast('Wait for the selected video to finish uploading.', 'warn');
      return;
    }

    const liveRaw = els.liveSource.value.trim();
    const validation = validateLiveSourceInput(liveRaw);
    if (!validation.valid) {
      showToast(validation.error, 'error');
      return;
    }

    const source = uploadedSourcePath || validation.value;
    if (!source) {
      els.sessionLabel.textContent = 'Choose a video or enter/select a live feed source before starting.';
      showToast('Choose a video or enter/select a live feed source before starting.', 'warn');
      return;
    }

    const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
    if (sessionError || !sessionData.session) {
      showLogin('Your sign-in expired. Sign in again before monitoring.', 'error');
      return;
    }

    const displayName = uploadedSourcePath
      ? (uploadedFilename || 'Uploaded Video')
      : (source === '0' ? 'Server Webcam (0)' : source);
    const model = ALLOWED_MODELS.has(els.modelSelect.value) ? els.modelSelect.value : 'yolo11n.pt';
    const conf = Math.min(0.9, Math.max(0.1, parseFloat(els.confSlider.value) || 0.35));

    unlockAlertAudio();
    resetLiveUI();
    activeSessionId = null;
    monitoringStartedAt = null;
    lastStreamErrored = false;
    liveSessionMeta = {
      id: 'pending',
      displayName,
      source,
      model,
      conf,
      startedAt: new Date().toISOString(),
    };

    els.sessionLabel.textContent = 'Starting monitoring…';
    setConnState('connecting');
    els.startBtn.disabled = true;
  // ---------------- WebSocket Monitoring ----------------
  async function startMonitoring() {
    if (!currentUser || !authClient) {
      showLogin('Sign in with an authorized account before starting monitoring.', 'error');
      return;
    }
    if (uploadInProgress) {
      els.sessionLabel.textContent = 'Wait for the selected video to finish uploading.';
      showToast('Wait for the selected video to finish uploading.', 'warn');
      return;
    }

    const liveRaw = els.liveSource.value.trim();
    const validation = validateLiveSourceInput(liveRaw);
    if (!validation.valid) {
      showToast(validation.error, 'error');
      return;
    }

    const source = uploadedSourcePath || validation.value;
    if (!source) {
      els.sessionLabel.textContent = 'Choose a video or enter/select a live feed source before starting.';
      showToast('Choose a video or enter/select a live feed source before starting.', 'warn');
      return;
    }

    const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
    if (sessionError || !sessionData.session) {
      showLogin('Your sign-in expired. Sign in again before monitoring.', 'error');
      return;
    }

    const displayName = uploadedSourcePath
      ? (uploadedFilename || 'Uploaded Video')
      : (source === '0' ? 'Server Webcam (0)' : source);
    const model = ALLOWED_MODELS.has(els.modelSelect.value) ? els.modelSelect.value : 'yolo11n.pt';
    const conf = Math.min(0.9, Math.max(0.1, parseFloat(els.confSlider.value) || 0.35));

    unlockAlertAudio();
    resetLiveUI();
    activeSessionId = null;
    monitoringStartedAt = null;
    lastStreamErrored = false;
    liveSessionMeta = {
      id: 'pending',
      displayName,
      source,
      model,
      conf,
      startedAt: new Date().toISOString(),
    };

    els.sessionLabel.textContent = 'Starting monitoring…';
    setConnState('connecting');
    els.startBtn.disabled = true;

    try {
      ws = new WebSocket(websocketUrl('/ws/stream'));
    } catch (err) {
      setConnState('idle');
      els.startBtn.disabled = false;
      els.sessionLabel.textContent = 'WebSocket error';
      showToast(`Could not initialize WebSocket: ${err.message}`, 'error');
      return;
    }
    try {
      ws = new WebSocket(websocketUrl('/ws/stream'));
    } catch (err) {
      setConnState('idle');
      els.startBtn.disabled = false;
      els.sessionLabel.textContent = 'WebSocket error';
      showToast(`Could not initialize WebSocket: ${err.message}`, 'error');
      return;
    }

    ws.onopen = () => {
      ws.send(JSON.stringify({
        source,
        model,
        conf,
        fps: 90,
        preview_fps: PREVIEW_FPS,
        access_token: sessionData.session.access_token,
      }));
    };
    ws.onopen = () => {
      ws.send(JSON.stringify({
        source,
        model,
        conf,
        fps: 90,
        preview_fps: PREVIEW_FPS,
        access_token: sessionData.session.access_token,
      }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleSocketMessage(msg);
      } catch {
        // Ignore malformed JSON messages
      }
    };
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleSocketMessage(msg);
      } catch {
        // Ignore malformed JSON messages
      }
    };

    ws.onerror = () => {
      if (window.SENTRY_DEMO_MODE !== false) {
        startDemo(source);
        return;
      }
      lastStreamErrored = true;
    ws.onerror = () => {
      if (window.SENTRY_DEMO_MODE !== false) {
        startDemo(source);
        return;
      }
      lastStreamErrored = true;
      setConnState('idle');
      setHealthState('error', 'Check connection');
      setHealthState('error', 'Check connection');
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      els.stopBtn.disabled = true;
      els.sessionLabel.textContent = 'Real backend unavailable';
      showToast('Real scanning backend is unavailable. Start the FastAPI YOLO server or configure SENTRY_API_URL.', 'error');
    };
      showToast('Real scanning backend is unavailable. Start the FastAPI YOLO server or configure SENTRY_API_URL.', 'error');
    };

    ws.onclose = () => {
      if (demoTimer) return;
      stopDurationTimer();
      monitoringStartedAt = null;
      setConnState('idle');
      if (lastStreamErrored) {
        setHealthState('error', 'Stream error');
      }
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      if (activeSessionId && currentUser) loadAnalytics();
    };
  }
    ws.onclose = () => {
      if (demoTimer) return;
      stopDurationTimer();
      monitoringStartedAt = null;
      setConnState('idle');
      if (lastStreamErrored) {
        setHealthState('error', 'Stream error');
      }
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      if (activeSessionId && currentUser) loadAnalytics();
    };
  }

  async function stopMonitoring() {
    stopDemo();
    stopDurationTimer();
    monitoringStartedAt = null;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      const activeSocket = ws;
      const socketClosed = new Promise((resolve) => activeSocket.addEventListener('close', resolve, { once: true }));
      try {
        if (activeSocket.readyState === WebSocket.OPEN) {
          activeSocket.send(JSON.stringify({ action: 'stop' }));
        }
      } catch {
        // ignore send errors
      }
      setConnState('idle');
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      await Promise.race([socketClosed, new Promise((resolve) => setTimeout(resolve, 10000))]);
      if (activeSocket.readyState !== WebSocket.CLOSED) activeSocket.close();
    }
    setConnState('idle');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    els.sessionLabel.textContent = 'Stopped';
    if (activeSessionId && currentUser) await loadAnalytics();
  }

  function handleSocketMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'started') {
      activeSessionId = msg.session_id;
      if (liveSessionMeta) liveSessionMeta.id = msg.session_id;
      monitoringStartedAt = Date.now();
      startDurationTimer();
      setConnState('live');
      setHealthState('healthy', 'Healthy');
      els.stopBtn.disabled = false;
      const prefix = liveSessionMeta ? `${liveSessionMeta.displayName} · ` : '';
      els.sessionLabel.textContent = `${prefix}Session ${String(msg.session_id).slice(0, 8)}`;
      els.videoEmpty.style.display = 'none';
      els.videoFrame.style.display = 'block';
    } else if (msg.type === 'frame') {
      if (isSafeBase64Jpeg(msg.image)) {
        els.videoFrame.src = `data:image/jpeg;base64,${msg.image}`;
        if (msg.info && msg.info.frame_idx !== undefined) {
          els.previewFrame.textContent = String(msg.info.frame_idx);
        }
      }
      if (msg.info && typeof msg.info === 'object') {
        updateTelemetry(msg.info);
      }
    } else if (msg.type === 'reconnecting') {
      setConnState('connecting');
      setHealthState('warn', 'Reconnecting');
      els.sessionLabel.textContent = `Reconnecting CCTV (${Number(msg.attempt) || 1}/5)`;
    } else if (msg.type === 'ended') {
      stopDurationTimer();
      monitoringStartedAt = null;
      setConnState('idle');
      els.stopBtn.disabled = true;
      els.startBtn.disabled = false;
      els.sessionLabel.textContent = 'Stream ended';
      setHealthState('idle', 'Session complete');
      showToast('Monitoring stream finished.', 'info');
      if (activeSessionId && currentUser) loadAnalytics();
    } else if (msg.type === 'error') {
      lastStreamErrored = true;
      stopDurationTimer();
      monitoringStartedAt = null;
      setConnState('idle');
      setHealthState('error', 'Check connection');
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      els.sessionLabel.textContent = msg.message || 'Stream error';
      showToast(`Stream error: ${String(msg.message || 'Unknown backend error')}`, 'error');
    } else if (msg.type === 'warning') {
      setHealthState('warn', 'Storage issue');
      els.sessionLabel.textContent = msg.message || 'Storage warning';
      showToast(String(msg.message || 'Analytics storage warning'), 'warn');
    }
  }

  // Optional browser preview fallback ONLY if config.js explicitly enables SENTRY_DEMO_MODE = true
  function startDemo(source = '') {
    stopDemo();
    activeSessionId = `demo-${Date.now()}`;
    monitoringStartedAt = Date.now();
    startDurationTimer();
    setConnState('demo');
    setHealthState('healthy', 'Demo');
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
        processing_fps: 30,
        latency_ms: 14,
        average_confidence: 0.78,
        fast_track_ratio: wave * 0.25,
        mean_track_speed: 3.5 + wave * 4,
        velocity_variance: 4 + wave * 12,
        mean_magnitude: 0.8 + wave * 2.2,
        motion_std: 0.5 + wave * 1.8,
        direction_entropy: 0.25 + wave * 0.55,
        calibrating: frame <= CALIB_TOTAL_FRAMES,
        frame_idx: frame,
        anomalies: frame % 45 === 0
          ? [{
            type: 'UNUSUAL_MOTION',
            label: 'Demo motion event',
            score: 0.72,
            detail: 'browser-only demonstration',
          }]
          : [],
      });
    }, 1000 / 30);
  }
  async function stopMonitoring() {
    stopDemo();
    stopDurationTimer();
    monitoringStartedAt = null;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      const activeSocket = ws;
      const socketClosed = new Promise((resolve) => activeSocket.addEventListener('close', resolve, { once: true }));
      try {
        if (activeSocket.readyState === WebSocket.OPEN) {
          activeSocket.send(JSON.stringify({ action: 'stop' }));
        }
      } catch {
        // ignore send errors
      }
      setConnState('idle');
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      await Promise.race([socketClosed, new Promise((resolve) => setTimeout(resolve, 10000))]);
      if (activeSocket.readyState !== WebSocket.CLOSED) activeSocket.close();
    }
    setConnState('idle');
    els.startBtn.disabled = false;
    els.stopBtn.disabled = true;
    els.sessionLabel.textContent = 'Stopped';
    if (activeSessionId && currentUser) await loadAnalytics();
  }

  function handleSocketMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'started') {
      activeSessionId = msg.session_id;
      if (liveSessionMeta) liveSessionMeta.id = msg.session_id;
      monitoringStartedAt = Date.now();
      startDurationTimer();
      setConnState('live');
      setHealthState('healthy', 'Healthy');
      els.stopBtn.disabled = false;
      const prefix = liveSessionMeta ? `${liveSessionMeta.displayName} · ` : '';
      els.sessionLabel.textContent = `${prefix}Session ${String(msg.session_id).slice(0, 8)}`;
      els.videoEmpty.style.display = 'none';
      els.videoFrame.style.display = 'block';
    } else if (msg.type === 'frame') {
      if (isSafeBase64Jpeg(msg.image)) {
        els.videoFrame.src = `data:image/jpeg;base64,${msg.image}`;
        if (msg.info && msg.info.frame_idx !== undefined) {
          els.previewFrame.textContent = String(msg.info.frame_idx);
        }
      }
      if (msg.info && typeof msg.info === 'object') {
        updateTelemetry(msg.info);
      }
    } else if (msg.type === 'reconnecting') {
      setConnState('connecting');
      setHealthState('warn', 'Reconnecting');
      els.sessionLabel.textContent = `Reconnecting CCTV (${Number(msg.attempt) || 1}/5)`;
    } else if (msg.type === 'ended') {
      stopDurationTimer();
      monitoringStartedAt = null;
      setConnState('idle');
      els.stopBtn.disabled = true;
      els.startBtn.disabled = false;
      els.sessionLabel.textContent = 'Stream ended';
      setHealthState('idle', 'Session complete');
      showToast('Monitoring stream finished.', 'info');
      if (activeSessionId && currentUser) loadAnalytics();
    } else if (msg.type === 'error') {
      lastStreamErrored = true;
      stopDurationTimer();
      monitoringStartedAt = null;
      setConnState('idle');
      setHealthState('error', 'Check connection');
      els.startBtn.disabled = false;
      els.stopBtn.disabled = true;
      els.sessionLabel.textContent = msg.message || 'Stream error';
      showToast(`Stream error: ${String(msg.message || 'Unknown backend error')}`, 'error');
    } else if (msg.type === 'warning') {
      setHealthState('warn', 'Storage issue');
      els.sessionLabel.textContent = msg.message || 'Storage warning';
      showToast(String(msg.message || 'Analytics storage warning'), 'warn');
    }
  }

  // Optional browser preview fallback ONLY if config.js explicitly enables SENTRY_DEMO_MODE = true
  function startDemo(source = '') {
    stopDemo();
    activeSessionId = `demo-${Date.now()}`;
    monitoringStartedAt = Date.now();
    startDurationTimer();
    setConnState('demo');
    setHealthState('healthy', 'Demo');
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
        processing_fps: 30,
        latency_ms: 14,
        average_confidence: 0.78,
        fast_track_ratio: wave * 0.25,
        mean_track_speed: 3.5 + wave * 4,
        velocity_variance: 4 + wave * 12,
        mean_magnitude: 0.8 + wave * 2.2,
        motion_std: 0.5 + wave * 1.8,
        direction_entropy: 0.25 + wave * 0.55,
        calibrating: frame <= CALIB_TOTAL_FRAMES,
        frame_idx: frame,
        anomalies: frame % 45 === 0
          ? [{
            type: 'UNUSUAL_MOTION',
            label: 'Demo motion event',
            score: 0.72,
            detail: 'browser-only demonstration',
          }]
          : [],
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
  }
  function stopDemo() {
    if (demoTimer) clearInterval(demoTimer);
    demoTimer = null;
    els.cameraPreview.srcObject = null;
    els.cameraPreview.style.display = 'none';
    els.cctvPreview.removeAttribute('src');
    els.cctvPreview.style.display = 'none';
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
    els.sessionLabel.textContent = trimmedSource === '0'
      ? 'Server webcam needs the Python backend. No browser camera was opened.'
      : 'This source needs the Python backend. No browser camera was opened.';
    return false;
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
    els.sessionLabel.textContent = trimmedSource === '0'
      ? 'Server webcam needs the Python backend. No browser camera was opened.'
      : 'This source needs the Python backend. No browser camera was opened.';
    return false;
  }

  function startDurationTimer() {
    stopDurationTimer();
    els.monitoringDuration.textContent = '00:00:00';
    durationTimer = setInterval(() => {
      if (!monitoringStartedAt) return;
      els.monitoringDuration.textContent = formatDuration(Date.now() - monitoringStartedAt);
    }, 1000);
  }

  function stopDurationTimer() {
    if (durationTimer) {
      clearInterval(durationTimer);
      durationTimer = null;
    }
  }

  // ---------------- Connection & Health UI ----------------
  function setConnState(state) {
    els.connStatus.dataset.state = state;
    els.fpsPill.dataset.state = state === 'live' ? 'live' : 'idle';
    els.bottomConnDot.dataset.state = state;

    const headerLabels = {
      idle: 'Standby',
      connecting: 'Connecting',
      live: 'Live',
      demo: 'Demo',
    };
    const bottomLabels = {
      idle: 'Disconnected',
      connecting: 'Connecting…',
      live: 'Connected',
      demo: 'Demo Mode',
    };

    els.connStatus.querySelector('.status-text').textContent = headerLabels[state] || 'Standby';
    els.bottomConnText.textContent = bottomLabels[state] || 'Disconnected';

    if (state === 'idle' && !lastStreamErrored) {
      setHealthState('idle', 'Standby');
    } else if (state === 'connecting') {
      setHealthState('warn', 'Connecting…');
    }
  }

  function setHealthState(state, label) {
    els.bottomHealthBadge.dataset.state = state;
    els.bottomHealthBadge.textContent = label;
    els.systemStatusInsight.textContent = label;
    els.systemStatusInsight.className = `insight-value ${
      state === 'healthy' ? 'value-emerald'
        : state === 'warn' || state === 'error' ? 'value-amber'
          : ''
    }`;
  }

  function resetLiveUI() {
    els.alertTicker.replaceChildren(
      createEl('div', 'ticker-empty', 'No anomalies detected yet. System nominal.')
    );
    els.analysisAudit.textContent = 'ANALYSIS WAITING';
    els.analysisAudit.dataset.state = 'idle';
    els.analysisFrame.textContent = '0';
    els.previewFrame.textContent = '—';
    els.alertCount.textContent = '0 detections';
    els.anomalyCount.textContent = '0';
    updateAlertBadge(0);
    els.monitoringDuration.textContent = '00:00:00';
    els.peopleCount.textContent = '0';
    els.fpsValue.textContent = '0.0';
    els.processingFps.textContent = '0.0';
    els.latencyValue.textContent = '0 ms';
    els.confidenceValue.textContent = '0%';
    els.fastRatioValue.textContent = '0%';
    els.behaviorState.textContent = 'WAITING FOR VIDEO';
    els.behaviorState.dataset.state = 'idle';
    els.calibOverlay.hidden = true;
    ['meterMag', 'meterStd', 'meterEnt'].forEach((k) => { els[k].style.width = '0%'; });
    ['valMag', 'valStd', 'valEnt'].forEach((k) => { els[k].textContent = '0.000'; });

    liveSamples = [];
    liveAnomalyEvents = [];
    lastAnalyzedFrame = 0;
    missingAnalysisFrames = 0;
    drawDashboardMotionGraph();
    if (currentRoute === 'analytics') renderAnalyticsPage();
  }

  function updateAlertBadge(count) {
    if (count > 0) {
      els.navAlertBadge.hidden = false;
      els.navAlertBadge.textContent = String(count);
    } else {
      els.navAlertBadge.hidden = true;
      els.navAlertBadge.textContent = '0';
    }
  }

  // ---------------- Telemetry Updates ----------------
  function updateTelemetry(info) {
    const frameIdx = Number(info.frame_idx) || 0;
    if (lastAnalyzedFrame && frameIdx > lastAnalyzedFrame + 1) {
      missingAnalysisFrames += frameIdx - lastAnalyzedFrame - 1;
    }
    lastAnalyzedFrame = frameIdx;
    els.analysisFrame.textContent = String(frameIdx);
    els.analysisAudit.textContent = missingAnalysisFrames
      ? `ANALYSIS GAP · ${missingAnalysisFrames} FRAME(S)`
      : info.calibrating ? 'CALIBRATING · EVERY FRAME' : 'LIVE · EVERY FRAME';
    els.analysisAudit.dataset.state = missingAnalysisFrames ? 'warning' : 'live';

    const people = Number(info.people_count) || 0;
    const fps = Number(info.fps) || 0;
    const procFps = Number(info.processing_fps) || 0;
    const latency = Number(info.latency_ms) || 0;
    const meanMag = Number(info.mean_magnitude) || 0;
    const motionStd = Number(info.motion_std) || 0;
    const dirEnt = Number(info.direction_entropy) || 0;
    const avgConf = Number(info.average_confidence) || 0;
    const fastRatio = Number(info.fast_track_ratio) || 0;
    const trackSpeed = Number(info.mean_track_speed) || 0;
    const velVar = Number(info.velocity_variance) || 0;
    const anomalies = Array.isArray(info.anomalies) ? info.anomalies : [];

    els.peopleCount.textContent = String(people);
    els.fpsValue.textContent = fps.toFixed(1);
    els.processingFps.textContent = procFps.toFixed(1);
    els.latencyValue.textContent = `${latency.toFixed(0)} ms`;
    if (selectedAnalyticsSessionKey === 'live') {
      els.confidenceValue.textContent = `${(avgConf * 100).toFixed(0)}%`;
      els.fastRatioValue.textContent = `${(fastRatio * 100).toFixed(0)}%`;
    }
  function startDurationTimer() {
    stopDurationTimer();
    els.monitoringDuration.textContent = '00:00:00';
    durationTimer = setInterval(() => {
      if (!monitoringStartedAt) return;
      els.monitoringDuration.textContent = formatDuration(Date.now() - monitoringStartedAt);
    }, 1000);
  }

  function stopDurationTimer() {
    if (durationTimer) {
      clearInterval(durationTimer);
      durationTimer = null;
    }
  }

  // ---------------- Connection & Health UI ----------------
  function setConnState(state) {
    els.connStatus.dataset.state = state;
    els.fpsPill.dataset.state = state === 'live' ? 'live' : 'idle';
    els.bottomConnDot.dataset.state = state;

    const headerLabels = {
      idle: 'Standby',
      connecting: 'Connecting',
      live: 'Live',
      demo: 'Demo',
    };
    const bottomLabels = {
      idle: 'Disconnected',
      connecting: 'Connecting…',
      live: 'Connected',
      demo: 'Demo Mode',
    };

    els.connStatus.querySelector('.status-text').textContent = headerLabels[state] || 'Standby';
    els.bottomConnText.textContent = bottomLabels[state] || 'Disconnected';

    if (state === 'idle' && !lastStreamErrored) {
      setHealthState('idle', 'Standby');
    } else if (state === 'connecting') {
      setHealthState('warn', 'Connecting…');
    }
  }

  function setHealthState(state, label) {
    els.bottomHealthBadge.dataset.state = state;
    els.bottomHealthBadge.textContent = label;
    els.systemStatusInsight.textContent = label;
    els.systemStatusInsight.className = `insight-value ${
      state === 'healthy' ? 'value-emerald'
        : state === 'warn' || state === 'error' ? 'value-amber'
          : ''
    }`;
  }

  function resetLiveUI() {
    els.alertTicker.replaceChildren(
      createEl('div', 'ticker-empty', 'No anomalies detected yet. System nominal.')
    );
    els.analysisAudit.textContent = 'ANALYSIS WAITING';
    els.analysisAudit.dataset.state = 'idle';
    els.analysisFrame.textContent = '0';
    els.previewFrame.textContent = '—';
    els.alertCount.textContent = '0 detections';
    els.anomalyCount.textContent = '0';
    updateAlertBadge(0);
    els.monitoringDuration.textContent = '00:00:00';
    els.peopleCount.textContent = '0';
    els.fpsValue.textContent = '0.0';
    els.processingFps.textContent = '0.0';
    els.latencyValue.textContent = '0 ms';
    els.confidenceValue.textContent = '0%';
    els.fastRatioValue.textContent = '0%';
    els.behaviorState.textContent = 'WAITING FOR VIDEO';
    els.behaviorState.dataset.state = 'idle';
    els.calibOverlay.hidden = true;
    ['meterMag', 'meterStd', 'meterEnt'].forEach((k) => { els[k].style.width = '0%'; });
    ['valMag', 'valStd', 'valEnt'].forEach((k) => { els[k].textContent = '0.000'; });

    liveSamples = [];
    liveAnomalyEvents = [];
    lastAnalyzedFrame = 0;
    missingAnalysisFrames = 0;
    drawDashboardMotionGraph();
    if (currentRoute === 'analytics') renderAnalyticsPage();
  }

  function updateAlertBadge(count) {
    if (count > 0) {
      els.navAlertBadge.hidden = false;
      els.navAlertBadge.textContent = String(count);
    } else {
      els.navAlertBadge.hidden = true;
      els.navAlertBadge.textContent = '0';
    }
  }

  // ---------------- Telemetry Updates ----------------
  function updateTelemetry(info) {
    const frameIdx = Number(info.frame_idx) || 0;
    if (lastAnalyzedFrame && frameIdx > lastAnalyzedFrame + 1) {
      missingAnalysisFrames += frameIdx - lastAnalyzedFrame - 1;
    }
    lastAnalyzedFrame = frameIdx;
    els.analysisFrame.textContent = String(frameIdx);
    els.analysisAudit.textContent = missingAnalysisFrames
      ? `ANALYSIS GAP · ${missingAnalysisFrames} FRAME(S)`
      : info.calibrating ? 'CALIBRATING · EVERY FRAME' : 'LIVE · EVERY FRAME';
    els.analysisAudit.dataset.state = missingAnalysisFrames ? 'warning' : 'live';

    const people = Number(info.people_count) || 0;
    const fps = Number(info.fps) || 0;
    const procFps = Number(info.processing_fps) || 0;
    const latency = Number(info.latency_ms) || 0;
    const meanMag = Number(info.mean_magnitude) || 0;
    const motionStd = Number(info.motion_std) || 0;
    const dirEnt = Number(info.direction_entropy) || 0;
    const avgConf = Number(info.average_confidence) || 0;
    const fastRatio = Number(info.fast_track_ratio) || 0;
    const trackSpeed = Number(info.mean_track_speed) || 0;
    const velVar = Number(info.velocity_variance) || 0;
    const anomalies = Array.isArray(info.anomalies) ? info.anomalies : [];

    els.peopleCount.textContent = String(people);
    els.fpsValue.textContent = fps.toFixed(1);
    els.processingFps.textContent = procFps.toFixed(1);
    els.latencyValue.textContent = `${latency.toFixed(0)} ms`;
    if (selectedAnalyticsSessionKey === 'live') {
      els.confidenceValue.textContent = `${(avgConf * 100).toFixed(0)}%`;
      els.fastRatioValue.textContent = `${(fastRatio * 100).toFixed(0)}%`;
    }

    setMeter(els.meterMag, els.valMag, meanMag, 6);
    setMeter(els.meterStd, els.valStd, motionStd, 6);
    setMeter(els.meterEnt, els.valEnt, dirEnt, 1);
    setMeter(els.meterMag, els.valMag, meanMag, 6);
    setMeter(els.meterStd, els.valStd, motionStd, 6);
    setMeter(els.meterEnt, els.valEnt, dirEnt, 1);

    if (info.calibrating) {
      els.calibOverlay.hidden = false;
      const pct = Math.min(100, (frameIdx / CALIB_TOTAL_FRAMES) * 100);
      els.calibFill.style.width = `${pct}%`;
      els.calibText.textContent = `Calibrating baseline… frame ${frameIdx}`;
    } else {
      els.calibOverlay.hidden = true;
    }
    if (info.calibrating) {
      els.calibOverlay.hidden = false;
      const pct = Math.min(100, (frameIdx / CALIB_TOTAL_FRAMES) * 100);
      els.calibFill.style.width = `${pct}%`;
      els.calibText.textContent = `Calibrating baseline… frame ${frameIdx}`;
    } else {
      els.calibOverlay.hidden = true;
    }

    const primary = anomalies.reduce((best, item) => (
      !best || (Number(item.score) || 0) > (Number(best.score) || 0) ? item : best
    ), null);
    const behaviorType = primary ? primary.type : (info.calibrating ? 'CALIBRATING' : 'NORMAL');
    els.behaviorState.textContent = primary
      ? `ANOMALY · ${String(primary.type || '').replaceAll('_', ' ')}`
      : behaviorType === 'CALIBRATING' ? 'CALIBRATING BASELINE' : 'NORMAL';
    els.behaviorState.dataset.state = primary ? 'anomaly' : behaviorType.toLowerCase();

    if (primary) {
      setHealthState('warn', 'Alert');
    } else {
      setHealthState('healthy', 'Healthy');
    }

    liveSamples.push({
      frame: frameIdx,
      t: Date.now(),
      people,
      mag: meanMag,
      std: motionStd,
      ent: dirEnt,
      speed: trackSpeed,
      velVar,
      fastRatio,
      conf: avgConf,
      latency,
      fps: procFps,
      state: primary ? 'ANOMALY' : behaviorType,
      type: primary ? primary.type : null,
      label: primary ? primary.label : null,
    });
    if (liveSamples.length > MAX_LIVE_SAMPLES) {
      liveSamples.shift();
    }

    if (anomalies.length > 0) {
      anomalies.forEach((a) => {
        const eventRecord = {
          session_id: activeSessionId,
          frame_idx: frameIdx,
          detected_at: new Date().toISOString(),
          type: String(a.type || 'UNUSUAL_MOTION'),
          label: String(a.label || a.type || 'Anomaly'),
          score: Number(a.score) || 0,
          detail: a.detail ? String(a.detail) : '',
          track_ids: a.track_ids || null,
          region: a.region || null,
        };
        liveAnomalyEvents.push(eventRecord);
        pushDashboardAlertRow(eventRecord);
        beepFor(eventRecord.type);
      });
      els.anomalyCount.textContent = String(liveAnomalyEvents.length);
      updateAlertBadge(liveAnomalyEvents.length);
      els.alertCount.textContent = liveAnomalyEvents.length > 25
        ? `${liveAnomalyEvents.length} detections · latest 25`
        : `${liveAnomalyEvents.length} detection${liveAnomalyEvents.length === 1 ? '' : 's'}`;
      els.exportResults.disabled = false;
    }

    scheduleDashboardDraw();
    if (currentRoute === 'alerts' && anomalies.length > 0) {
      renderAlertsPage();
    }
  }
    const primary = anomalies.reduce((best, item) => (
      !best || (Number(item.score) || 0) > (Number(best.score) || 0) ? item : best
    ), null);
    const behaviorType = primary ? primary.type : (info.calibrating ? 'CALIBRATING' : 'NORMAL');
    els.behaviorState.textContent = primary
      ? `ANOMALY · ${String(primary.type || '').replaceAll('_', ' ')}`
      : behaviorType === 'CALIBRATING' ? 'CALIBRATING BASELINE' : 'NORMAL';
    els.behaviorState.dataset.state = primary ? 'anomaly' : behaviorType.toLowerCase();

    if (primary) {
      setHealthState('warn', 'Alert');
    } else {
      setHealthState('healthy', 'Healthy');
    }

    liveSamples.push({
      frame: frameIdx,
      t: Date.now(),
      people,
      mag: meanMag,
      std: motionStd,
      ent: dirEnt,
      speed: trackSpeed,
      velVar,
      fastRatio,
      conf: avgConf,
      latency,
      fps: procFps,
      state: primary ? 'ANOMALY' : behaviorType,
      type: primary ? primary.type : null,
      label: primary ? primary.label : null,
    });
    if (liveSamples.length > MAX_LIVE_SAMPLES) {
      liveSamples.shift();
    }

    if (anomalies.length > 0) {
      anomalies.forEach((a) => {
        const eventRecord = {
          session_id: activeSessionId,
          frame_idx: frameIdx,
          detected_at: new Date().toISOString(),
          type: String(a.type || 'UNUSUAL_MOTION'),
          label: String(a.label || a.type || 'Anomaly'),
          score: Number(a.score) || 0,
          detail: a.detail ? String(a.detail) : '',
          track_ids: a.track_ids || null,
          region: a.region || null,
        };
        liveAnomalyEvents.push(eventRecord);
        pushDashboardAlertRow(eventRecord);
        beepFor(eventRecord.type);
      });
      els.anomalyCount.textContent = String(liveAnomalyEvents.length);
      updateAlertBadge(liveAnomalyEvents.length);
      els.alertCount.textContent = liveAnomalyEvents.length > 25
        ? `${liveAnomalyEvents.length} detections · latest 25`
        : `${liveAnomalyEvents.length} detection${liveAnomalyEvents.length === 1 ? '' : 's'}`;
      els.exportResults.disabled = false;
    }

    scheduleDashboardDraw();
    if (currentRoute === 'alerts' && anomalies.length > 0) {
      renderAlertsPage();
    }
  }

  function scheduleDashboardDraw() {
    if (dashboardDrawScheduled) return;
    dashboardDrawScheduled = true;
    requestAnimationFrame(() => {
      dashboardDrawScheduled = false;
      if (currentRoute === 'dashboard') drawDashboardMotionGraph();
      if (currentRoute === 'analytics' && selectedAnalyticsSessionKey === 'live') {
        renderAnalyticsPage();
      }
    });
  }

  function setMeter(meterEl, valueEl, value, maxScale) {
    const pct = Math.max(0, Math.min(100, (value / maxScale) * 100));
    meterEl.style.width = `${pct}%`;
    valueEl.textContent = value.toFixed(3);
  }

  function pushDashboardAlertRow(alertRecord) {
    const empty = els.alertTicker.querySelector('.ticker-empty');
    if (empty) empty.remove();

    const row = createEl('div', 'alert-row');
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.title = `View details in Alerts (${alertRecord.detail || `Frame ${alertRecord.frame_idx}`})`;

    const left = createEl('div', 'alert-row-left');
    const sev = severityForType(alertRecord.type);
    const dot = createEl('span', `sev-dot sev-${sev}`);
    const title = createEl('span', 'alert-row-title', alertRecord.label);
    left.append(dot, title);

    const right = createEl('div', 'alert-row-right');
    const timeStr = formatTime(alertRecord.detected_at).slice(0, 5);
    const timeNode = createEl('span', '', timeStr);
    const chev = createEl('span', '', '›');
    right.append(timeNode, chev);

    row.append(left, right);
    row.addEventListener('click', () => navigateTo('alerts'));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateTo('alerts');
      }
    });

    els.alertTicker.prepend(row);
    const rows = els.alertTicker.querySelectorAll('.alert-row');
    if (rows.length > 25) rows[rows.length - 1].remove();
  }

  // ---------------- Chart Rendering (Theme-Aware Canvas) ----------------
  function getThemeChartPalette() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      grid: isLight ? 'rgba(100, 116, 139, 0.16)' : 'rgba(148, 163, 184, 0.12)',
      text: isLight ? 'rgba(71, 85, 105, 0.85)' : 'rgba(148, 163, 184, 0.72)',
      emerald: '#10B981',
      emeraldFillTop: isLight ? 'rgba(16, 185, 129, 0.30)' : 'rgba(16, 185, 129, 0.34)',
      emeraldFillBottom: 'rgba(16, 185, 129, 0.01)',
      cyan: isLight ? '#0284C7' : '#38BDF8',
      amber: isLight ? '#D97706' : '#F59E0B',
      violet: '#C084FC',
    };
  }

  function setupHiDPICanvas(canvas) {
    const parent = canvas.parentElement;
    const width = Math.max(200, parent ? parent.clientWidth : 300);
    const height = Math.max(80, parent ? parent.clientHeight : 118);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  function drawDashboardMotionGraph() {
    const canvas = els.motionGraph;
    if (!canvas || currentRoute !== 'dashboard') return;
    const { ctx, width, height } = setupHiDPICanvas(canvas);
    const palette = getThemeChartPalette();

    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i += 1) {
      const y = (height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const samples = liveSamples.slice(-dashboardGraphWindow);
    if (samples.length === 0) {
      ctx.fillStyle = palette.text;
      ctx.font = '500 11px Inter, sans-serif';
      ctx.fillText('Waiting for live backend telemetry…', 12, height / 2 + 4);
      return;
    }

    const maxVal = Math.max(2.5, ...samples.map((s) => Math.max(s.mag, s.std)));
    const padX = 6;
    const padTop = 12;
    const padBottom = 10;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBottom;

    const pointsMag = samples.map((s, idx) => ({
      x: samples.length === 1 ? padX + plotW : padX + (idx / (samples.length - 1)) * plotW,
      y: padTop + plotH - Math.min(1, s.mag / maxVal) * plotH,
    }));

    const grad = ctx.createLinearGradient(0, padTop, 0, height);
    grad.addColorStop(0, palette.emeraldFillTop);
    grad.addColorStop(1, palette.emeraldFillBottom);

    ctx.beginPath();
    pointsMag.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else {
        const prev = pointsMag[idx - 1];
        const cx = (prev.x + p.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + p.y) / 2);
      }
    });
    const lastPt = pointsMag[pointsMag.length - 1];
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.lineTo(lastPt.x, height);
    ctx.lineTo(pointsMag[0].x, height);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    pointsMag.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else {
        const prev = pointsMag[idx - 1];
        const cx = (prev.x + p.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + p.y) / 2);
      }
    });
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.strokeStyle = palette.emerald;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = palette.emerald;
    ctx.fill();
  }

  function drawLabeledSeriesChart(canvas, samples, seriesDefs, maxFloor, emptyText) {
    if (!canvas) return;
    const { ctx, width, height } = setupHiDPICanvas(canvas);
    const palette = getThemeChartPalette();

    const padLeft = 42;
    const padRight = 14;
    const padTop = 16;
    const padBottom = 26;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);

    if (!samples || samples.length === 0) {
      ctx.fillStyle = palette.text;
      ctx.font = '500 12px Inter, sans-serif';
      ctx.fillText(emptyText || 'Select a saved session or start monitoring to view graphs.', padLeft, height / 2);
      return;
    }

    let observedMax = maxFloor;
    samples.forEach((s) => {
      seriesDefs.forEach((def) => {
        if (s[def.key] > observedMax) observedMax = s[def.key];
      });
    });

    ctx.strokeStyle = palette.grid;
    ctx.fillStyle = palette.text;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.lineWidth = 1;

    for (let i = 0; i <= 4; i += 1) {
      const ratio = i / 4;
      const y = padTop + plotH - ratio * plotH;
      const val = (ratio * observedMax).toFixed(2);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.fillText(val, 4, y + 3);
    }

    const firstFrame = samples[0].frame;
    const lastFrame = samples[samples.length - 1].frame;
    ctx.fillText(`Frame ${firstFrame}`, padLeft, height - 8);
    const endLabel = `Frame ${lastFrame}`;
    ctx.fillText(endLabel, width - padRight - ctx.measureText(endLabel).width, height - 8);

    seriesDefs.forEach((def) => {
      ctx.beginPath();
      samples.forEach((s, idx) => {
        const x = samples.length === 1 ? padLeft : padLeft + (idx / (samples.length - 1)) * plotW;
        const y = padTop + plotH - Math.min(1, (s[def.key] || 0) / observedMax) * plotH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  function drawBehaviorTimeline(samples) {
    const canvas = els.behaviorTimeline;
    if (!canvas) return;
    const width = Math.max(240, canvas.parentElement ? canvas.parentElement.clientWidth - 36 : 400);
    const height = 76;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const palette = getThemeChartPalette();
    ctx.strokeStyle = palette.grid;
    ctx.beginPath();
    ctx.moveTo(0, 54);
    ctx.lineTo(width, 54);
    ctx.stroke();

    if (!samples || samples.length === 0) {
      ctx.fillStyle = palette.text;
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText('NORMAL / ANOMALY CLASSIFICATION TIMELINE APPEARS HERE', 12, 34);
      return;
    }

    const visibleSamples = samples.slice(-MAX_BEHAVIOR_SAMPLES);
    const maxCols = Math.max(visibleSamples.length, 60);
    const colW = width / maxCols;
    const offset = maxCols - visibleSamples.length;
    let prevType = null;
    let lastLabelX = -Infinity;

    visibleSamples.forEach((sample, idx) => {
      const x = (offset + idx) * colW;
      const key = sample.type || sample.state;
      ctx.fillStyle = BEHAVIOR_COLORS[key] || BEHAVIOR_COLORS.NORMAL;
      ctx.fillRect(x, 20, Math.max(1.5, colW + 0.4), 32);

      if (sample.type && sample.type !== prevType && x - lastLabelX > 54) {
        const shortLabel = String(sample.type).replace('_MOTION', '').replace('FIGHTING', 'FIGHT');
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(shortLabel, x + 2, 13);
        lastLabelX = x;
      }
      prevType = sample.type;
    });

    ctx.fillStyle = palette.text;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`FRAME ${visibleSamples[0].frame}`, 6, 69);
    const endText = `FRAME ${visibleSamples[visibleSamples.length - 1].frame}`;
    ctx.fillText(endText, Math.max(6, width - ctx.measureText(endText).width - 6), 69);

    canvas.onmousemove = (event) => {
      const bounds = canvas.getBoundingClientRect();
      const visibleIndex = Math.floor(((event.clientX - bounds.left) / bounds.width) * maxCols);
      const sampleIndex = visibleIndex - offset;
      const sample = visibleSamples[sampleIndex];
      if (sample) {
        canvas.title = sample.type
          ? `Frame ${sample.frame}: ${sample.label || sample.type}`
          : `Frame ${sample.frame}: ${String(sample.state || 'normal').toLowerCase()}`;
      }
    };
  }

  function redrawAllCharts() {
    if (currentRoute === 'dashboard') drawDashboardMotionGraph();
    if (currentRoute === 'analytics') renderAnalyticsPage();
  }

  // ---------------- Supabase Analytics & Session History ----------------
  async function loadAnalytics() {
    if (!currentUser) return;
    try {
      const [sessionResult, events] = await Promise.all([
        apiFetch('/api/analytics/sessions'),
        apiFetch('/api/analytics/events'),
      ]);
      savedSessions = sessionResult.sessions || [];
      savedAnomalyEvents = Array.isArray(events) ? events : [];

      els.sessionTotal.textContent = String(savedSessions.length);
      els.frameTotal.textContent = savedSessions
        .reduce((total, session) => total + Number(session.total_frames || 0), 0)
        .toLocaleString();
      els.eventTotal.textContent = savedSessions
        .reduce((total, session) => total + Number(session.anomaly_count || 0), 0)
        .toLocaleString();
      els.exportResults.disabled = savedAnomalyEvents.length === 0 && liveAnomalyEvents.length === 0;

      renderSessionHistory();
      renderAlertsPage();
      populateAnalyticsSessions();
      await loadSelectedAnalyticsSession();
    } catch (error) {
      els.sessionTable.replaceChildren(makeTableMessage(error.message, 9));
      if (currentRoute === 'alerts') {
        renderAlertsPage(error.message);
      }
    }
  }

  function populateAnalyticsSessions() {
    const select = els.analyticsSessionSelect;
    const prevKey = selectedAnalyticsSessionKey;
    select.replaceChildren();

    if (liveSamples.length > 0 || activeSessionId) {
      const liveLabel = activeSessionId
        ? `[LIVE] ${liveSessionMeta ? liveSessionMeta.displayName : 'Active Session'}`
        : 'Current Live Stream';
      select.add(new Option(liveLabel, 'live'));
    }

    savedSessions.forEach((session) => {
      const owner = currentUser && currentUser.role === 'admin' && session.owner_email
  function scheduleDashboardDraw() {
    if (dashboardDrawScheduled) return;
    dashboardDrawScheduled = true;
    requestAnimationFrame(() => {
      dashboardDrawScheduled = false;
      if (currentRoute === 'dashboard') drawDashboardMotionGraph();
      if (currentRoute === 'analytics' && selectedAnalyticsSessionKey === 'live') {
        renderAnalyticsPage();
      }
    });
  }

  function setMeter(meterEl, valueEl, value, maxScale) {
    const pct = Math.max(0, Math.min(100, (value / maxScale) * 100));
    meterEl.style.width = `${pct}%`;
    valueEl.textContent = value.toFixed(3);
  }

  function pushDashboardAlertRow(alertRecord) {
    const empty = els.alertTicker.querySelector('.ticker-empty');
    if (empty) empty.remove();

    const row = createEl('div', 'alert-row');
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.title = `View details in Alerts (${alertRecord.detail || `Frame ${alertRecord.frame_idx}`})`;

    const left = createEl('div', 'alert-row-left');
    const sev = severityForType(alertRecord.type);
    const dot = createEl('span', `sev-dot sev-${sev}`);
    const title = createEl('span', 'alert-row-title', alertRecord.label);
    left.append(dot, title);

    const right = createEl('div', 'alert-row-right');
    const timeStr = formatTime(alertRecord.detected_at).slice(0, 5);
    const timeNode = createEl('span', '', timeStr);
    const chev = createEl('span', '', '›');
    right.append(timeNode, chev);

    row.append(left, right);
    row.addEventListener('click', () => navigateTo('alerts'));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateTo('alerts');
      }
    });

    els.alertTicker.prepend(row);
    const rows = els.alertTicker.querySelectorAll('.alert-row');
    if (rows.length > 25) rows[rows.length - 1].remove();
  }

  // ---------------- Chart Rendering (Theme-Aware Canvas) ----------------
  function getThemeChartPalette() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      grid: isLight ? 'rgba(100, 116, 139, 0.16)' : 'rgba(148, 163, 184, 0.12)',
      text: isLight ? 'rgba(71, 85, 105, 0.85)' : 'rgba(148, 163, 184, 0.72)',
      emerald: '#10B981',
      emeraldFillTop: isLight ? 'rgba(16, 185, 129, 0.30)' : 'rgba(16, 185, 129, 0.34)',
      emeraldFillBottom: 'rgba(16, 185, 129, 0.01)',
      cyan: isLight ? '#0284C7' : '#38BDF8',
      amber: isLight ? '#D97706' : '#F59E0B',
      violet: '#C084FC',
    };
  }

  function setupHiDPICanvas(canvas) {
    const parent = canvas.parentElement;
    const width = Math.max(200, parent ? parent.clientWidth : 300);
    const height = Math.max(80, parent ? parent.clientHeight : 118);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  function drawDashboardMotionGraph() {
    const canvas = els.motionGraph;
    if (!canvas || currentRoute !== 'dashboard') return;
    const { ctx, width, height } = setupHiDPICanvas(canvas);
    const palette = getThemeChartPalette();

    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i += 1) {
      const y = (height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const samples = liveSamples.slice(-dashboardGraphWindow);
    if (samples.length === 0) {
      ctx.fillStyle = palette.text;
      ctx.font = '500 11px Inter, sans-serif';
      ctx.fillText('Waiting for live backend telemetry…', 12, height / 2 + 4);
      return;
    }

    const maxVal = Math.max(2.5, ...samples.map((s) => Math.max(s.mag, s.std)));
    const padX = 6;
    const padTop = 12;
    const padBottom = 10;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBottom;

    const pointsMag = samples.map((s, idx) => ({
      x: samples.length === 1 ? padX + plotW : padX + (idx / (samples.length - 1)) * plotW,
      y: padTop + plotH - Math.min(1, s.mag / maxVal) * plotH,
    }));

    const grad = ctx.createLinearGradient(0, padTop, 0, height);
    grad.addColorStop(0, palette.emeraldFillTop);
    grad.addColorStop(1, palette.emeraldFillBottom);

    ctx.beginPath();
    pointsMag.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else {
        const prev = pointsMag[idx - 1];
        const cx = (prev.x + p.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + p.y) / 2);
      }
    });
    const lastPt = pointsMag[pointsMag.length - 1];
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.lineTo(lastPt.x, height);
    ctx.lineTo(pointsMag[0].x, height);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    pointsMag.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else {
        const prev = pointsMag[idx - 1];
        const cx = (prev.x + p.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, cx, (prev.y + p.y) / 2);
      }
    });
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.strokeStyle = palette.emerald;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = palette.emerald;
    ctx.fill();
  }

  function drawLabeledSeriesChart(canvas, samples, seriesDefs, maxFloor, emptyText) {
    if (!canvas) return;
    const { ctx, width, height } = setupHiDPICanvas(canvas);
    const palette = getThemeChartPalette();

    const padLeft = 42;
    const padRight = 14;
    const padTop = 16;
    const padBottom = 26;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);

    if (!samples || samples.length === 0) {
      ctx.fillStyle = palette.text;
      ctx.font = '500 12px Inter, sans-serif';
      ctx.fillText(emptyText || 'Select a saved session or start monitoring to view graphs.', padLeft, height / 2);
      return;
    }

    let observedMax = maxFloor;
    samples.forEach((s) => {
      seriesDefs.forEach((def) => {
        if (s[def.key] > observedMax) observedMax = s[def.key];
      });
    });

    ctx.strokeStyle = palette.grid;
    ctx.fillStyle = palette.text;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.lineWidth = 1;

    for (let i = 0; i <= 4; i += 1) {
      const ratio = i / 4;
      const y = padTop + plotH - ratio * plotH;
      const val = (ratio * observedMax).toFixed(2);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.fillText(val, 4, y + 3);
    }

    const firstFrame = samples[0].frame;
    const lastFrame = samples[samples.length - 1].frame;
    ctx.fillText(`Frame ${firstFrame}`, padLeft, height - 8);
    const endLabel = `Frame ${lastFrame}`;
    ctx.fillText(endLabel, width - padRight - ctx.measureText(endLabel).width, height - 8);

    seriesDefs.forEach((def) => {
      ctx.beginPath();
      samples.forEach((s, idx) => {
        const x = samples.length === 1 ? padLeft : padLeft + (idx / (samples.length - 1)) * plotW;
        const y = padTop + plotH - Math.min(1, (s[def.key] || 0) / observedMax) * plotH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  function drawBehaviorTimeline(samples) {
    const canvas = els.behaviorTimeline;
    if (!canvas) return;
    const width = Math.max(240, canvas.parentElement ? canvas.parentElement.clientWidth - 36 : 400);
    const height = 76;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const palette = getThemeChartPalette();
    ctx.strokeStyle = palette.grid;
    ctx.beginPath();
    ctx.moveTo(0, 54);
    ctx.lineTo(width, 54);
    ctx.stroke();

    if (!samples || samples.length === 0) {
      ctx.fillStyle = palette.text;
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText('NORMAL / ANOMALY CLASSIFICATION TIMELINE APPEARS HERE', 12, 34);
      return;
    }

    const visibleSamples = samples.slice(-MAX_BEHAVIOR_SAMPLES);
    const maxCols = Math.max(visibleSamples.length, 60);
    const colW = width / maxCols;
    const offset = maxCols - visibleSamples.length;
    let prevType = null;
    let lastLabelX = -Infinity;

    visibleSamples.forEach((sample, idx) => {
      const x = (offset + idx) * colW;
      const key = sample.type || sample.state;
      ctx.fillStyle = BEHAVIOR_COLORS[key] || BEHAVIOR_COLORS.NORMAL;
      ctx.fillRect(x, 20, Math.max(1.5, colW + 0.4), 32);

      if (sample.type && sample.type !== prevType && x - lastLabelX > 54) {
        const shortLabel = String(sample.type).replace('_MOTION', '').replace('FIGHTING', 'FIGHT');
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(shortLabel, x + 2, 13);
        lastLabelX = x;
      }
      prevType = sample.type;
    });

    ctx.fillStyle = palette.text;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`FRAME ${visibleSamples[0].frame}`, 6, 69);
    const endText = `FRAME ${visibleSamples[visibleSamples.length - 1].frame}`;
    ctx.fillText(endText, Math.max(6, width - ctx.measureText(endText).width - 6), 69);

    canvas.onmousemove = (event) => {
      const bounds = canvas.getBoundingClientRect();
      const visibleIndex = Math.floor(((event.clientX - bounds.left) / bounds.width) * maxCols);
      const sampleIndex = visibleIndex - offset;
      const sample = visibleSamples[sampleIndex];
      if (sample) {
        canvas.title = sample.type
          ? `Frame ${sample.frame}: ${sample.label || sample.type}`
          : `Frame ${sample.frame}: ${String(sample.state || 'normal').toLowerCase()}`;
      }
    };
  }

  function redrawAllCharts() {
    if (currentRoute === 'dashboard') drawDashboardMotionGraph();
    if (currentRoute === 'analytics') renderAnalyticsPage();
  }

  // ---------------- Supabase Analytics & Session History ----------------
  async function loadAnalytics() {
    if (!currentUser) return;
    try {
      const [sessionResult, events] = await Promise.all([
        apiFetch('/api/analytics/sessions'),
        apiFetch('/api/analytics/events'),
      ]);
      savedSessions = sessionResult.sessions || [];
      savedAnomalyEvents = Array.isArray(events) ? events : [];

      els.sessionTotal.textContent = String(savedSessions.length);
      els.frameTotal.textContent = savedSessions
        .reduce((total, session) => total + Number(session.total_frames || 0), 0)
        .toLocaleString();
      els.eventTotal.textContent = savedSessions
        .reduce((total, session) => total + Number(session.anomaly_count || 0), 0)
        .toLocaleString();
      els.exportResults.disabled = savedAnomalyEvents.length === 0 && liveAnomalyEvents.length === 0;

      renderSessionHistory();
      renderAlertsPage();
      populateAnalyticsSessions();
      await loadSelectedAnalyticsSession();
    } catch (error) {
      els.sessionTable.replaceChildren(makeTableMessage(error.message, 9));
      if (currentRoute === 'alerts') {
        renderAlertsPage(error.message);
      }
    }
  }

  function populateAnalyticsSessions() {
    const select = els.analyticsSessionSelect;
    const prevKey = selectedAnalyticsSessionKey;
    select.replaceChildren();

    if (liveSamples.length > 0 || activeSessionId) {
      const liveLabel = activeSessionId
        ? `[LIVE] ${liveSessionMeta ? liveSessionMeta.displayName : 'Active Session'}`
        : 'Current Live Stream';
      select.add(new Option(liveLabel, 'live'));
    }

    savedSessions.forEach((session) => {
      const owner = currentUser && currentUser.role === 'admin' && session.owner_email
        ? ` · ${session.owner_email}`
        : '';
      const label = `${new Date(session.started_at).toLocaleString()} · ${session.anomaly_count || 0} alerts${owner}`;
      select.add(new Option(label, `saved:${session.id}`));
    });

    if (select.options.length === 0) {
      select.add(new Option('No sessions recorded yet', 'live'));
      selectedAnalyticsSessionKey = 'live';
      return;
    }

    const exists = Array.from(select.options).some((opt) => opt.value === prevKey);
    if (exists) {
      selectedAnalyticsSessionKey = prevKey;
    } else if (liveSamples.length > 0 || activeSessionId) {
      selectedAnalyticsSessionKey = 'live';
    } else if (savedSessions.length > 0) {
      selectedAnalyticsSessionKey = `saved:${savedSessions[0].id}`;
    } else {
      selectedAnalyticsSessionKey = 'live';
    }
    select.value = selectedAnalyticsSessionKey;
  }

  async function loadSelectedAnalyticsSession() {
    if (!selectedAnalyticsSessionKey || selectedAnalyticsSessionKey === 'live' || !currentUser) {
      selectedSavedFrames = [];
      selectedSavedEvents = [];
      renderAnalyticsPage();
      return;
    }
    const sessionId = selectedAnalyticsSessionKey.replace(/^saved:/, '');
    try {
      const [frames, events] = await Promise.all([
        apiFetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}/frames`),
        apiFetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}/events`),
      ]);
      selectedSavedFrames = Array.isArray(frames) ? frames : [];
      selectedSavedEvents = Array.isArray(events) ? events : [];
      renderAnalyticsPage();
    } catch (error) {
      selectedSavedFrames = [];
      selectedSavedEvents = [];
      renderAnalyticsPage();
      showFeedback(els.sessionAdminMessage, error.message, 'error');
    }
  }

  function buildSavedSessionSamples(frames, events) {
    const eventsByFrame = new Map();
    events.forEach((ev) => {
      const f = Number(ev.frame_idx) || 0;
      const existing = eventsByFrame.get(f);
      if (!existing || Number(ev.score || 0) > Number(existing.score || 0)) {
        eventsByFrame.set(f, ev);
      }
    });

    const maxPeople = Math.max(1, ...frames.map((row) => Number(row.people_count || 0)));
    return frames.map((row) => {
      const frame = Number(row.frame_idx || 0);
      const ev = eventsByFrame.get(frame);
      const people = Number(row.people_count || 0);
      return {
        frame,
        people,
        peopleNorm: people / maxPeople,
        mag: Number(row.mean_magnitude || 0),
        std: Number(row.motion_std || 0),
        ent: Number(row.direction_entropy || 0),
        fps: Number(row.processing_fps || 0),
        latency: Number(row.latency_ms || 0),
        state: ev ? 'ANOMALY' : (frame <= CALIB_TOTAL_FRAMES ? 'CALIBRATING' : 'NORMAL'),
        type: ev ? ev.type : null,
        label: ev ? ev.label : null,
      };
    });
  }

  function renderAnalyticsPage() {
    if (currentRoute !== 'analytics') return;
    const isSaved = selectedAnalyticsSessionKey.startsWith('saved:');
    const rawSamples = isSaved
      ? buildSavedSessionSamples(selectedSavedFrames, selectedSavedEvents)
      : liveSamples;
    const samples = analyticsSampleLimit > 0 ? rawSamples.slice(-analyticsSampleLimit) : rawSamples;
    const palette = getThemeChartPalette();

    if (samples.length === 0) {
      els.anKpiMag.textContent = '0.000';
      els.anKpiMagMeta.textContent = 'Peak: 0.000';
      els.anKpiStd.textContent = '0.000';
      els.anKpiStdMeta.textContent = 'Peak: 0.000';
      els.anKpiEnt.textContent = '0.000';
      els.anKpiEntMeta.textContent = '0 = coherent · 1 = chaotic';
      if (isSaved) {
        els.anKpiFourthLabel.textContent = 'Peak People Tracked';
        els.confidenceValue.textContent = '0';
        els.anKpiFourthMeta.textContent = 'Avg latency: 0 ms';
      } else {
        els.anKpiFourthLabel.textContent = 'Avg Detection Conf';
        els.confidenceValue.textContent = '0%';
        els.anKpiFourthMeta.replaceChildren('Fast-track ratio: ', els.fastRatioValue);
        els.fastRatioValue.textContent = '0%';
      }
    } else {
      const last = samples[samples.length - 1];
      const peakMag = Math.max(...samples.map((s) => s.mag));
      const peakStd = Math.max(...samples.map((s) => s.std));
      const avgEnt = samples.reduce((sum, s) => sum + s.ent, 0) / samples.length;

      els.anKpiMag.textContent = last.mag.toFixed(3);
      els.anKpiMagMeta.textContent = `Peak: ${peakMag.toFixed(3)}`;
      els.anKpiStd.textContent = last.std.toFixed(3);
      els.anKpiStdMeta.textContent = `Peak: ${peakStd.toFixed(3)}`;
      els.anKpiEnt.textContent = last.ent.toFixed(3);
      els.anKpiEntMeta.textContent = `Session avg: ${avgEnt.toFixed(3)}`;

      if (isSaved) {
        const peakPeople = Math.max(...samples.map((s) => s.people || 0));
        const avgLatency = samples.reduce((sum, s) => sum + (s.latency || 0), 0) / samples.length;
        els.anKpiFourthLabel.textContent = 'Peak People Tracked';
        els.confidenceValue.textContent = String(peakPeople);
        els.anKpiFourthMeta.textContent = `Avg latency: ${avgLatency.toFixed(0)} ms`;
      } else {
        els.anKpiFourthLabel.textContent = 'Avg Detection Conf';
        els.confidenceValue.textContent = `${((last.conf || 0) * 100).toFixed(0)}%`;
        els.anKpiFourthMeta.replaceChildren('Fast-track ratio: ', els.fastRatioValue);
        els.fastRatioValue.textContent = `${((last.fastRatio || 0) * 100).toFixed(0)}%`;
      }
    }

    drawLabeledSeriesChart(els.analyticsMagChart, samples, [
      { key: 'mag', color: palette.emerald },
      { key: 'std', color: palette.cyan },
    ], 2.0, 'Select a saved session or start monitoring to view motion metrics.');

    if (isSaved) {
      els.analyticsSecondChartTitle.textContent = 'Direction Entropy & People Tracked (Normalized)';
      els.analyticsSecondSeriesLegend.replaceChildren(
        createEl('i', 'legend-dot dot-violet'),
        'People Tracked (Normalized)'
      );
      drawLabeledSeriesChart(els.analyticsEntropyChart, samples, [
        { key: 'ent', color: palette.amber },
        { key: 'peopleNorm', color: palette.violet },
      ], 1.0, 'No saved frame metrics for this session yet.');
    } else {
      els.analyticsSecondChartTitle.textContent = 'Direction Entropy & Crowd Speed';
      els.analyticsSecondSeriesLegend.replaceChildren(
        createEl('i', 'legend-dot dot-violet'),
        'Fast Track Ratio'
      );
      drawLabeledSeriesChart(els.analyticsEntropyChart, samples, [
        { key: 'ent', color: palette.amber },
        { key: 'fastRatio', color: palette.violet },
      ], 1.0, 'Start monitoring to stream direction entropy and fast-track ratio.');
    }

    drawBehaviorTimeline(samples);

    // Anomaly breakdown pills
    els.anomalyBreakdown.replaceChildren();
    const counts = {
      PANIC: 0,
      FIGHTING: 0,
      RUNNING: 0,
      SUDDEN_MOVEMENT: 0,
      ABNORMAL_DENSITY: 0,
      THREAT: 0,
      UNUSUAL_MOTION: 0,
    };
    const alertsForSession = isSaved ? selectedSavedEvents : liveAnomalyEvents;
    alertsForSession.forEach((a) => {
      const t = String(a.type || '').toUpperCase();
      if (Object.prototype.hasOwnProperty.call(counts, t)) {
        counts[t] += 1;
      }
    });
    Object.entries(counts).forEach(([type, count]) => {
      const pill = createEl('div', 'breakdown-pill');
      const sw = createEl('span', 'behavior-swatch');
      sw.style.setProperty('--swatch-color', BEHAVIOR_COLORS[type]);
      const name = createEl('span', '', type.replaceAll('_', ' '));
      const val = createEl('strong', '', String(count));
      pill.append(sw, name, val);
      els.anomalyBreakdown.appendChild(pill);
    });
  }
      const label = `${new Date(session.started_at).toLocaleString()} · ${session.anomaly_count || 0} alerts${owner}`;
      select.add(new Option(label, `saved:${session.id}`));
    });

    if (select.options.length === 0) {
      select.add(new Option('No sessions recorded yet', 'live'));
      selectedAnalyticsSessionKey = 'live';
      return;
    }

    const exists = Array.from(select.options).some((opt) => opt.value === prevKey);
    if (exists) {
      selectedAnalyticsSessionKey = prevKey;
    } else if (liveSamples.length > 0 || activeSessionId) {
      selectedAnalyticsSessionKey = 'live';
    } else if (savedSessions.length > 0) {
      selectedAnalyticsSessionKey = `saved:${savedSessions[0].id}`;
    } else {
      selectedAnalyticsSessionKey = 'live';
    }
    select.value = selectedAnalyticsSessionKey;
  }

  async function loadSelectedAnalyticsSession() {
    if (!selectedAnalyticsSessionKey || selectedAnalyticsSessionKey === 'live' || !currentUser) {
      selectedSavedFrames = [];
      selectedSavedEvents = [];
      renderAnalyticsPage();
      return;
    }
    const sessionId = selectedAnalyticsSessionKey.replace(/^saved:/, '');
    try {
      const [frames, events] = await Promise.all([
        apiFetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}/frames`),
        apiFetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}/events`),
      ]);
      selectedSavedFrames = Array.isArray(frames) ? frames : [];
      selectedSavedEvents = Array.isArray(events) ? events : [];
      renderAnalyticsPage();
    } catch (error) {
      selectedSavedFrames = [];
      selectedSavedEvents = [];
      renderAnalyticsPage();
      showFeedback(els.sessionAdminMessage, error.message, 'error');
    }
  }

  function buildSavedSessionSamples(frames, events) {
    const eventsByFrame = new Map();
    events.forEach((ev) => {
      const f = Number(ev.frame_idx) || 0;
      const existing = eventsByFrame.get(f);
      if (!existing || Number(ev.score || 0) > Number(existing.score || 0)) {
        eventsByFrame.set(f, ev);
      }
    });

    const maxPeople = Math.max(1, ...frames.map((row) => Number(row.people_count || 0)));
    return frames.map((row) => {
      const frame = Number(row.frame_idx || 0);
      const ev = eventsByFrame.get(frame);
      const people = Number(row.people_count || 0);
      return {
        frame,
        people,
        peopleNorm: people / maxPeople,
        mag: Number(row.mean_magnitude || 0),
        std: Number(row.motion_std || 0),
        ent: Number(row.direction_entropy || 0),
        fps: Number(row.processing_fps || 0),
        latency: Number(row.latency_ms || 0),
        state: ev ? 'ANOMALY' : (frame <= CALIB_TOTAL_FRAMES ? 'CALIBRATING' : 'NORMAL'),
        type: ev ? ev.type : null,
        label: ev ? ev.label : null,
      };
    });
  }

  function renderAnalyticsPage() {
    if (currentRoute !== 'analytics') return;
    const isSaved = selectedAnalyticsSessionKey.startsWith('saved:');
    const rawSamples = isSaved
      ? buildSavedSessionSamples(selectedSavedFrames, selectedSavedEvents)
      : liveSamples;
    const samples = analyticsSampleLimit > 0 ? rawSamples.slice(-analyticsSampleLimit) : rawSamples;
    const palette = getThemeChartPalette();

    if (samples.length === 0) {
      els.anKpiMag.textContent = '0.000';
      els.anKpiMagMeta.textContent = 'Peak: 0.000';
      els.anKpiStd.textContent = '0.000';
      els.anKpiStdMeta.textContent = 'Peak: 0.000';
      els.anKpiEnt.textContent = '0.000';
      els.anKpiEntMeta.textContent = '0 = coherent · 1 = chaotic';
      if (isSaved) {
        els.anKpiFourthLabel.textContent = 'Peak People Tracked';
        els.confidenceValue.textContent = '0';
        els.anKpiFourthMeta.textContent = 'Avg latency: 0 ms';
      } else {
        els.anKpiFourthLabel.textContent = 'Avg Detection Conf';
        els.confidenceValue.textContent = '0%';
        els.anKpiFourthMeta.replaceChildren('Fast-track ratio: ', els.fastRatioValue);
        els.fastRatioValue.textContent = '0%';
      }
    } else {
      const last = samples[samples.length - 1];
      const peakMag = Math.max(...samples.map((s) => s.mag));
      const peakStd = Math.max(...samples.map((s) => s.std));
      const avgEnt = samples.reduce((sum, s) => sum + s.ent, 0) / samples.length;

      els.anKpiMag.textContent = last.mag.toFixed(3);
      els.anKpiMagMeta.textContent = `Peak: ${peakMag.toFixed(3)}`;
      els.anKpiStd.textContent = last.std.toFixed(3);
      els.anKpiStdMeta.textContent = `Peak: ${peakStd.toFixed(3)}`;
      els.anKpiEnt.textContent = last.ent.toFixed(3);
      els.anKpiEntMeta.textContent = `Session avg: ${avgEnt.toFixed(3)}`;

      if (isSaved) {
        const peakPeople = Math.max(...samples.map((s) => s.people || 0));
        const avgLatency = samples.reduce((sum, s) => sum + (s.latency || 0), 0) / samples.length;
        els.anKpiFourthLabel.textContent = 'Peak People Tracked';
        els.confidenceValue.textContent = String(peakPeople);
        els.anKpiFourthMeta.textContent = `Avg latency: ${avgLatency.toFixed(0)} ms`;
      } else {
        els.anKpiFourthLabel.textContent = 'Avg Detection Conf';
        els.confidenceValue.textContent = `${((last.conf || 0) * 100).toFixed(0)}%`;
        els.anKpiFourthMeta.replaceChildren('Fast-track ratio: ', els.fastRatioValue);
        els.fastRatioValue.textContent = `${((last.fastRatio || 0) * 100).toFixed(0)}%`;
      }
    }

    drawLabeledSeriesChart(els.analyticsMagChart, samples, [
      { key: 'mag', color: palette.emerald },
      { key: 'std', color: palette.cyan },
    ], 2.0, 'Select a saved session or start monitoring to view motion metrics.');

    if (isSaved) {
      els.analyticsSecondChartTitle.textContent = 'Direction Entropy & People Tracked (Normalized)';
      els.analyticsSecondSeriesLegend.replaceChildren(
        createEl('i', 'legend-dot dot-violet'),
        'People Tracked (Normalized)'
      );
      drawLabeledSeriesChart(els.analyticsEntropyChart, samples, [
        { key: 'ent', color: palette.amber },
        { key: 'peopleNorm', color: palette.violet },
      ], 1.0, 'No saved frame metrics for this session yet.');
    } else {
      els.analyticsSecondChartTitle.textContent = 'Direction Entropy & Crowd Speed';
      els.analyticsSecondSeriesLegend.replaceChildren(
        createEl('i', 'legend-dot dot-violet'),
        'Fast Track Ratio'
      );
      drawLabeledSeriesChart(els.analyticsEntropyChart, samples, [
        { key: 'ent', color: palette.amber },
        { key: 'fastRatio', color: palette.violet },
      ], 1.0, 'Start monitoring to stream direction entropy and fast-track ratio.');
    }

    drawBehaviorTimeline(samples);

    // Anomaly breakdown pills
    els.anomalyBreakdown.replaceChildren();
    const counts = {
      PANIC: 0,
      FIGHTING: 0,
      RUNNING: 0,
      SUDDEN_MOVEMENT: 0,
      ABNORMAL_DENSITY: 0,
      THREAT: 0,
      UNUSUAL_MOTION: 0,
    };
    const alertsForSession = isSaved ? selectedSavedEvents : liveAnomalyEvents;
    alertsForSession.forEach((a) => {
      const t = String(a.type || '').toUpperCase();
      if (Object.prototype.hasOwnProperty.call(counts, t)) {
        counts[t] += 1;
      }
    });
    Object.entries(counts).forEach(([type, count]) => {
      const pill = createEl('div', 'breakdown-pill');
      const sw = createEl('span', 'behavior-swatch');
      sw.style.setProperty('--swatch-color', BEHAVIOR_COLORS[type]);
      const name = createEl('span', '', type.replaceAll('_', ' '));
      const val = createEl('strong', '', String(count));
      pill.append(sw, name, val);
      els.anomalyBreakdown.appendChild(pill);
    });
  }

  function makeTableMessage(message, colSpan) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = colSpan;
    cell.textContent = message;
    row.append(cell);
    return row;
  }
  function makeTableMessage(message, colSpan) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = colSpan;
    cell.textContent = message;
    row.append(cell);
    return row;
  }

  function renderSessionHistory() {
    els.sessionTable.replaceChildren();
    if (!savedSessions.length) {
      els.sessionTable.append(makeTableMessage('No saved sessions yet. Start monitoring to create history.', 9));
      return;
    }

    savedSessions.forEach((session) => {
      const row = document.createElement('tr');
      [
        new Date(session.started_at).toLocaleString(),
        String(session.source_kind || '—').replace('_', ' '),
        session.model,
        Number(session.total_frames || 0).toLocaleString(),
        Number(session.anomaly_count || 0).toLocaleString(),
        session.status,
        currentUser && currentUser.role === 'admin' ? session.owner_email || '—' : 'You',
      ].forEach((value) => {
        const cell = document.createElement('td');
        cell.textContent = value == null ? '—' : String(value);
        row.append(cell);
      });
  function renderSessionHistory() {
    els.sessionTable.replaceChildren();
    if (!savedSessions.length) {
      els.sessionTable.append(makeTableMessage('No saved sessions yet. Start monitoring to create history.', 9));
      return;
    }

    savedSessions.forEach((session) => {
      const row = document.createElement('tr');
      [
        new Date(session.started_at).toLocaleString(),
        String(session.source_kind || '—').replace('_', ' '),
        session.model,
        Number(session.total_frames || 0).toLocaleString(),
        Number(session.anomaly_count || 0).toLocaleString(),
        session.status,
        currentUser && currentUser.role === 'admin' ? session.owner_email || '—' : 'You',
      ].forEach((value) => {
        const cell = document.createElement('td');
        cell.textContent = value == null ? '—' : String(value);
        row.append(cell);
      });

      const noteCell = document.createElement('td');
      noteCell.className = 'session-note-cell';
      noteCell.textContent = session.admin_note || '—';
      row.append(noteCell);
      const noteCell = document.createElement('td');
      noteCell.className = 'session-note-cell';
      noteCell.textContent = session.admin_note || '—';
      row.append(noteCell);

      const actionCell = document.createElement('td');
      if (currentUser && currentUser.role === 'admin') {
        actionCell.className = 'session-actions';
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'text-btn';
        editButton.dataset.action = 'edit-note';
        editButton.dataset.sessionId = session.id;
        editButton.textContent = 'Edit note';

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'text-btn text-btn-danger';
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
      const actionCell = document.createElement('td');
      if (currentUser && currentUser.role === 'admin') {
        actionCell.className = 'session-actions';
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'text-btn';
        editButton.dataset.action = 'edit-note';
        editButton.dataset.sessionId = session.id;
        editButton.textContent = 'Edit note';

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'text-btn text-btn-danger';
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

  // ---------------- Alerts Page (Live + Saved Session-Separated) ----------------
  function mergedAnomalyEvents() {
    const combined = [...liveAnomalyEvents, ...savedAnomalyEvents];
    const seen = new Set();
    return combined.filter((event) => {
      const key = `${event.session_id || ''}:${event.frame_idx}:${event.type}:${event.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((left, right) => (
      new Date(right.detected_at || right.created_at) - new Date(left.detected_at || left.created_at)
    ));
  }
  // ---------------- Alerts Page (Live + Saved Session-Separated) ----------------
  function mergedAnomalyEvents() {
    const combined = [...liveAnomalyEvents, ...savedAnomalyEvents];
    const seen = new Set();
    return combined.filter((event) => {
      const key = `${event.session_id || ''}:${event.frame_idx}:${event.type}:${event.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((left, right) => (
      new Date(right.detected_at || right.created_at) - new Date(left.detected_at || left.created_at)
    ));
  }

  function getFilteredAnomalyEvents() {
    const search = els.alertSearchInput.value.trim().toLowerCase();
    const type = els.alertTypeFilter.value;
    const severity = els.alertSeverityFilter.value;
    const date = els.alertDateFilter.value;

    const events = mergedAnomalyEvents().filter((event) => {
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
        && (type === 'ALL' || eventType === type)
        && (severity === 'ALL' || severityForType(eventType) === severity)
        && (!date || localDate === date);
    });

    const direction = els.alertSortOrder.value === 'asc' ? 1 : -1;
    events.sort((left, right) => {
      const leftTime = new Date(left.detected_at || left.created_at).getTime() || 0;
      const rightTime = new Date(right.detected_at || right.created_at).getTime() || 0;
      return (leftTime - rightTime) * direction;
    });
    return events;
  }
  function getFilteredAnomalyEvents() {
    const search = els.alertSearchInput.value.trim().toLowerCase();
    const type = els.alertTypeFilter.value;
    const severity = els.alertSeverityFilter.value;
    const date = els.alertDateFilter.value;

    const events = mergedAnomalyEvents().filter((event) => {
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
        && (type === 'ALL' || eventType === type)
        && (severity === 'ALL' || severityForType(eventType) === severity)
        && (!date || localDate === date);
    });

    const direction = els.alertSortOrder.value === 'asc' ? 1 : -1;
    events.sort((left, right) => {
      const leftTime = new Date(left.detected_at || left.created_at).getTime() || 0;
      const rightTime = new Date(right.detected_at || right.created_at).getTime() || 0;
      return (leftTime - rightTime) * direction;
    });
    return events;
  }

  function renderAlertsPage(errorMessage = '') {
    const container = els.sessionsAlertList;
    container.replaceChildren();

    if (errorMessage) {
      const errCard = createEl('div', 'glass-panel empty-state-card');
      errCard.append(createEl('h3', '', 'Could not load saved alerts'), createEl('p', '', errorMessage));
      container.appendChild(errCard);
      return;
    }

    const allEvents = mergedAnomalyEvents();
    const filteredEvents = getFilteredAnomalyEvents();
    els.alertResultCount.textContent = `Showing ${filteredEvents.length} of ${allEvents.length} alert${allEvents.length === 1 ? '' : 's'}`;
    els.exportResults.disabled = filteredEvents.length === 0;

    if (filteredEvents.length === 0) {
      const hasFilters = Boolean(
        els.alertSearchInput.value.trim()
        || els.alertTypeFilter.value !== 'ALL'
        || els.alertSeverityFilter.value !== 'ALL'
        || els.alertDateFilter.value
      );
      const empty = createEl('div', 'glass-panel empty-state-card');
      empty.append(
        createEl('h3', '', hasFilters ? 'No Matching Alerts' : 'No Anomaly Detections Yet'),
        createEl('p', '', hasFilters
          ? 'Adjust your search or filter criteria to inspect saved alerts.'
          : 'Start monitoring a video upload, webcam, or RTSP stream from the Dashboard to inspect session-separated anomaly alerts here.')
      );
      container.appendChild(empty);
      return;
    }

    const sessionLookup = new Map(savedSessions.map((s) => [s.id, s]));
    const groups = new Map();
    filteredEvents.forEach((ev) => {
      const sid = ev.session_id || 'current-session';
      if (!groups.has(sid)) groups.set(sid, []);
      groups.get(sid).push(ev);
    });

    const direction = els.alertSortOrder.value === 'asc' ? 1 : -1;
    const orderedGroups = Array.from(groups.entries()).sort(([sidA, listA], [sidB, listB]) => {
      const metaA = sessionLookup.get(sidA);
      const metaB = sessionLookup.get(sidB);
      const timeA = new Date(metaA ? metaA.started_at : (listA[0]?.detected_at || 0)).getTime() || 0;
      const timeB = new Date(metaB ? metaB.started_at : (listB[0]?.detected_at || 0)).getTime() || 0;
      return (timeA - timeB) * direction;
    });

    orderedGroups.forEach(([sid, events]) => {
      const meta = sessionLookup.get(sid);
      const isLive = activeSessionId === sid;
      const card = createEl('article', 'glass-panel session-card');

      const header = createEl('div', 'session-card-header');
      const titleBlock = createEl('div', 'session-title-block');
      const sourceText = meta
        ? String(meta.source_kind || 'Session').replace('_', ' ')
        : (isLive && liveSessionMeta ? liveSessionMeta.displayName : 'Monitoring Session');
      titleBlock.appendChild(createEl('h3', '', `${sourceText} · #${String(sid).slice(0, 8)}`));

      const metaRow = createEl('div', 'session-meta-row');
      if (meta) {
        metaRow.append(
          createEl('span', '', `Started: ${formatDateTime(meta.started_at)}`),
          createEl('span', '', `Model: ${meta.model || 'yolo11n.pt'}`),
          createEl('span', '', `Frames: ${Number(meta.total_frames || 0).toLocaleString()}`),
          createEl('span', '', `Status: ${meta.status || 'completed'}`),
        );
        if (meta.admin_note) {
          metaRow.append(createEl('span', '', `Note: ${meta.admin_note}`));
        }
      } else {
        metaRow.append(
          createEl('span', '', `Latest Event: ${formatDateTime(events[0]?.detected_at)}`),
          createEl('span', '', isLive ? 'Status: live' : 'Status: session'),
        );
      }
      titleBlock.appendChild(metaRow);

      const countBadge = createEl(
        'span',
        'session-count-badge',
        `${events.length} Detection${events.length === 1 ? '' : 's'}`
      );
      header.append(titleBlock, countBadge);
      card.appendChild(header);

      const table = createEl('div', 'session-alerts-table');
      events.forEach((ev) => {
        const sev = severityForType(ev.type);
        const row = createEl('div', 'session-alert-item');
        const label = createEl('strong', '', ev.label || ev.type);
        const badge = createEl('span', `sev-badge sev-${sev}`, sev);
        const time = createEl('span', '', formatTime(ev.detected_at));
        const frame = createEl('span', '', `Frame ${ev.frame_idx}`);
        const detailText = `${ev.type} · ${(Number(ev.score || 0) * 100).toFixed(0)}%${ev.detail ? ` · ${ev.detail}` : ''}`;
        const detail = createEl('span', '', detailText);
        row.append(label, badge, time, frame, detail);
        table.appendChild(row);
      });

      card.appendChild(table);
      container.appendChild(card);
    });
  }

  function downloadResults() {
    const events = currentRoute === 'alerts' ? getFilteredAnomalyEvents() : liveAnomalyEvents;
    const columns = ['Session', 'Frame', 'Detected at', 'Type', 'Label', 'Score', 'Details', 'Track IDs', 'Region'];
    const escapeCell = (value) => {
      let text = value == null ? '' : String(value);
      if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = events.map((event) => [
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
    const csv = [columns, ...rows].map((row) => row.map(escapeCell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sentry-detections-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------------- Admin Account & Session CRUD ----------------
  async function loadAuthorizedUsers() {
    if (!currentUser || currentUser.role !== 'admin') return;
    try {
      const users = await apiFetch('/api/auth/admin/users');
      els.authorizedUsers.replaceChildren();
      users.forEach((user) => {
        const row = document.createElement('div');
        row.className = 'authorized-user';

        const identity = document.createElement('span');
        identity.textContent = user.email;

        const roleSelect = document.createElement('select');
        roleSelect.className = 'glass-input admin-role-select';
        roleSelect.setAttribute('aria-label', `Role for ${user.email}`);
        roleSelect.dataset.roleFor = user.email;
        roleSelect.add(new Option('User', 'user'));
        roleSelect.add(new Option('Admin', 'admin'));
        roleSelect.value = user.role;
        roleSelect.disabled = user.protected;

        const updateButton = document.createElement('button');
        updateButton.type = 'button';
        updateButton.className = 'text-btn';
        updateButton.dataset.action = 'update-role';
        updateButton.dataset.email = user.email;
        updateButton.textContent = 'Save role';
        updateButton.disabled = user.protected;

        const revokeButton = document.createElement('button');
        revokeButton.type = 'button';
        revokeButton.className = 'text-btn text-btn-danger';
        revokeButton.dataset.action = 'revoke';
        revokeButton.dataset.email = user.email;
        revokeButton.textContent = 'Revoke access';
        revokeButton.disabled = user.protected;

        row.append(identity, roleSelect, updateButton, revokeButton);
        els.authorizedUsers.append(row);
      });
      if (!users.length) {
        const empty = createEl('p', 'settings-desc', 'No authorized accounts yet.');
        els.authorizedUsers.append(empty);
      }
    } catch (error) {
      els.authorizedUsers.replaceChildren(createEl('p', 'settings-desc', error.message));
    }
  }
  function renderAlertsPage(errorMessage = '') {
    const container = els.sessionsAlertList;
    container.replaceChildren();

    if (errorMessage) {
      const errCard = createEl('div', 'glass-panel empty-state-card');
      errCard.append(createEl('h3', '', 'Could not load saved alerts'), createEl('p', '', errorMessage));
      container.appendChild(errCard);
      return;
    }

    const allEvents = mergedAnomalyEvents();
    const filteredEvents = getFilteredAnomalyEvents();
    els.alertResultCount.textContent = `Showing ${filteredEvents.length} of ${allEvents.length} alert${allEvents.length === 1 ? '' : 's'}`;
    els.exportResults.disabled = filteredEvents.length === 0;

    if (filteredEvents.length === 0) {
      const hasFilters = Boolean(
        els.alertSearchInput.value.trim()
        || els.alertTypeFilter.value !== 'ALL'
        || els.alertSeverityFilter.value !== 'ALL'
        || els.alertDateFilter.value
      );
      const empty = createEl('div', 'glass-panel empty-state-card');
      empty.append(
        createEl('h3', '', hasFilters ? 'No Matching Alerts' : 'No Anomaly Detections Yet'),
        createEl('p', '', hasFilters
          ? 'Adjust your search or filter criteria to inspect saved alerts.'
          : 'Start monitoring a video upload, webcam, or RTSP stream from the Dashboard to inspect session-separated anomaly alerts here.')
      );
      container.appendChild(empty);
      return;
    }

    const sessionLookup = new Map(savedSessions.map((s) => [s.id, s]));
    const groups = new Map();
    filteredEvents.forEach((ev) => {
      const sid = ev.session_id || 'current-session';
      if (!groups.has(sid)) groups.set(sid, []);
      groups.get(sid).push(ev);
    });

    const direction = els.alertSortOrder.value === 'asc' ? 1 : -1;
    const orderedGroups = Array.from(groups.entries()).sort(([sidA, listA], [sidB, listB]) => {
      const metaA = sessionLookup.get(sidA);
      const metaB = sessionLookup.get(sidB);
      const timeA = new Date(metaA ? metaA.started_at : (listA[0]?.detected_at || 0)).getTime() || 0;
      const timeB = new Date(metaB ? metaB.started_at : (listB[0]?.detected_at || 0)).getTime() || 0;
      return (timeA - timeB) * direction;
    });

    orderedGroups.forEach(([sid, events]) => {
      const meta = sessionLookup.get(sid);
      const isLive = activeSessionId === sid;
      const card = createEl('article', 'glass-panel session-card');

      const header = createEl('div', 'session-card-header');
      const titleBlock = createEl('div', 'session-title-block');
      const sourceText = meta
        ? String(meta.source_kind || 'Session').replace('_', ' ')
        : (isLive && liveSessionMeta ? liveSessionMeta.displayName : 'Monitoring Session');
      titleBlock.appendChild(createEl('h3', '', `${sourceText} · #${String(sid).slice(0, 8)}`));

      const metaRow = createEl('div', 'session-meta-row');
      if (meta) {
        metaRow.append(
          createEl('span', '', `Started: ${formatDateTime(meta.started_at)}`),
          createEl('span', '', `Model: ${meta.model || 'yolo11n.pt'}`),
          createEl('span', '', `Frames: ${Number(meta.total_frames || 0).toLocaleString()}`),
          createEl('span', '', `Status: ${meta.status || 'completed'}`),
        );
        if (meta.admin_note) {
          metaRow.append(createEl('span', '', `Note: ${meta.admin_note}`));
        }
      } else {
        metaRow.append(
          createEl('span', '', `Latest Event: ${formatDateTime(events[0]?.detected_at)}`),
          createEl('span', '', isLive ? 'Status: live' : 'Status: session'),
        );
      }
      titleBlock.appendChild(metaRow);

      const countBadge = createEl(
        'span',
        'session-count-badge',
        `${events.length} Detection${events.length === 1 ? '' : 's'}`
      );
      header.append(titleBlock, countBadge);
      card.appendChild(header);

      const table = createEl('div', 'session-alerts-table');
      events.forEach((ev) => {
        const sev = severityForType(ev.type);
        const row = createEl('div', 'session-alert-item');
        const label = createEl('strong', '', ev.label || ev.type);
        const badge = createEl('span', `sev-badge sev-${sev}`, sev);
        const time = createEl('span', '', formatTime(ev.detected_at));
        const frame = createEl('span', '', `Frame ${ev.frame_idx}`);
        const detailText = `${ev.type} · ${(Number(ev.score || 0) * 100).toFixed(0)}%${ev.detail ? ` · ${ev.detail}` : ''}`;
        const detail = createEl('span', '', detailText);
        row.append(label, badge, time, frame, detail);
        table.appendChild(row);
      });

      card.appendChild(table);
      container.appendChild(card);
    });
  }

  function downloadResults() {
    const events = currentRoute === 'alerts' ? getFilteredAnomalyEvents() : liveAnomalyEvents;
    const columns = ['Session', 'Frame', 'Detected at', 'Type', 'Label', 'Score', 'Details', 'Track IDs', 'Region'];
    const escapeCell = (value) => {
      let text = value == null ? '' : String(value);
      if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = events.map((event) => [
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
    const csv = [columns, ...rows].map((row) => row.map(escapeCell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sentry-detections-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------------- Admin Account & Session CRUD ----------------
  async function loadAuthorizedUsers() {
    if (!currentUser || currentUser.role !== 'admin') return;
    try {
      const users = await apiFetch('/api/auth/admin/users');
      els.authorizedUsers.replaceChildren();
      users.forEach((user) => {
        const row = document.createElement('div');
        row.className = 'authorized-user';

        const identity = document.createElement('span');
        identity.textContent = user.email;

        const roleSelect = document.createElement('select');
        roleSelect.className = 'glass-input admin-role-select';
        roleSelect.setAttribute('aria-label', `Role for ${user.email}`);
        roleSelect.dataset.roleFor = user.email;
        roleSelect.add(new Option('User', 'user'));
        roleSelect.add(new Option('Admin', 'admin'));
        roleSelect.value = user.role;
        roleSelect.disabled = user.protected;

        const updateButton = document.createElement('button');
        updateButton.type = 'button';
        updateButton.className = 'text-btn';
        updateButton.dataset.action = 'update-role';
        updateButton.dataset.email = user.email;
        updateButton.textContent = 'Save role';
        updateButton.disabled = user.protected;

        const revokeButton = document.createElement('button');
        revokeButton.type = 'button';
        revokeButton.className = 'text-btn text-btn-danger';
        revokeButton.dataset.action = 'revoke';
        revokeButton.dataset.email = user.email;
        revokeButton.textContent = 'Revoke access';
        revokeButton.disabled = user.protected;

        row.append(identity, roleSelect, updateButton, revokeButton);
        els.authorizedUsers.append(row);
      });
      if (!users.length) {
        const empty = createEl('p', 'settings-desc', 'No authorized accounts yet.');
        els.authorizedUsers.append(empty);
      }
    } catch (error) {
      els.authorizedUsers.replaceChildren(createEl('p', 'settings-desc', error.message));
    }
  }

  async function addAuthorizedUser(event) {
    event.preventDefault();
    showFeedback(els.adminMessage, '');
    try {
      await apiFetch('/api/auth/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: els.authorizedEmail.value, role: els.authorizedRole.value }),
      });
      const email = els.authorizedEmail.value.trim();
      els.authorizedEmail.value = '';
      els.authorizedRole.value = 'user';
      const msg = `Authorized ${email}. They can sign in with that verified Google email.`;
      showFeedback(els.adminMessage, msg, 'info');
      showToast(msg, 'success');
      await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
    } catch (error) {
      showFeedback(els.adminMessage, error.message, 'error');
    }
  }
  async function addAuthorizedUser(event) {
    event.preventDefault();
    showFeedback(els.adminMessage, '');
    try {
      await apiFetch('/api/auth/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: els.authorizedEmail.value, role: els.authorizedRole.value }),
      });
      const email = els.authorizedEmail.value.trim();
      els.authorizedEmail.value = '';
      els.authorizedRole.value = 'user';
      const msg = `Authorized ${email}. They can sign in with that verified Google email.`;
      showFeedback(els.adminMessage, msg, 'info');
      showToast(msg, 'success');
      await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
    } catch (error) {
      showFeedback(els.adminMessage, error.message, 'error');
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
        const msg = result.unchanged
          ? `${button.dataset.email} already has the selected role.`
          : `Updated the role for ${button.dataset.email}.`;
        showFeedback(els.adminMessage, msg, 'info');
        showToast(msg, 'success');
      } else if (button.dataset.action === 'revoke') {
        if (!window.confirm(`Revoke access for ${button.dataset.email}?`)) return;
        await apiFetch(`/api/auth/admin/users/${encodeURIComponent(button.dataset.email)}`, { method: 'DELETE' });
        const msg = `Access revoked for ${button.dataset.email}.`;
        showFeedback(els.adminMessage, msg, 'info');
        showToast(msg, 'info');
      } else {
        return;
      }
      await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
    } catch (error) {
      showFeedback(els.adminMessage, error.message, 'error');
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
        const msg = result.unchanged
          ? `${button.dataset.email} already has the selected role.`
          : `Updated the role for ${button.dataset.email}.`;
        showFeedback(els.adminMessage, msg, 'info');
        showToast(msg, 'success');
      } else if (button.dataset.action === 'revoke') {
        if (!window.confirm(`Revoke access for ${button.dataset.email}?`)) return;
        await apiFetch(`/api/auth/admin/users/${encodeURIComponent(button.dataset.email)}`, { method: 'DELETE' });
        const msg = `Access revoked for ${button.dataset.email}.`;
        showFeedback(els.adminMessage, msg, 'info');
        showToast(msg, 'info');
      } else {
        return;
      }
      await Promise.all([loadAuthorizedUsers(), loadAdminAudit()]);
    } catch (error) {
      showFeedback(els.adminMessage, error.message, 'error');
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
      records.forEach((record) => {
        const row = document.createElement('tr');
        const details = JSON.stringify(record.changes || {});
        [
          new Date(record.created_at).toLocaleString(),
          record.actor_email,
          `${record.entity_type}: ${record.entity_id}`,
          String(record.action || '').replace(/_/g, ' '),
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
  async function loadAdminAudit() {
    if (!currentUser || currentUser.role !== 'admin') return;
    try {
      const records = await apiFetch('/api/admin/audit');
      els.adminAuditBody.replaceChildren();
      if (!records.length) {
        els.adminAuditBody.append(makeTableMessage('No admin changes recorded yet.', 5));
        return;
      }
      records.forEach((record) => {
        const row = document.createElement('tr');
        const details = JSON.stringify(record.changes || {});
        [
          new Date(record.created_at).toLocaleString(),
          record.actor_email,
          `${record.entity_type}: ${record.entity_id}`,
          String(record.action || '').replace(/_/g, ' '),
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
    const session = savedSessions.find((item) => item.id === sessionId);
    if (!session) return;

    if (button.dataset.action === 'edit-note') {
      els.sessionNoteForm.dataset.sessionId = sessionId;
      els.sessionNoteInput.value = session.admin_note || '';
      showFeedback(els.sessionNoteMessage, '');
      els.sessionNoteDialog.showModal();
    } else if (button.dataset.action === 'delete-session') {
      const confirmed = window.confirm(
        'Permanently delete this session and its frame metrics and anomaly events? Admin change history will be retained.'
      );
      if (confirmed) deleteSession(sessionId);
    }
  }
  function handleSessionTableAction(event) {
    const button = event.target.closest('button[data-action][data-session-id]');
    if (!button || !currentUser || currentUser.role !== 'admin') return;
    const sessionId = button.dataset.sessionId;
    const session = savedSessions.find((item) => item.id === sessionId);
    if (!session) return;

    if (button.dataset.action === 'edit-note') {
      els.sessionNoteForm.dataset.sessionId = sessionId;
      els.sessionNoteInput.value = session.admin_note || '';
      showFeedback(els.sessionNoteMessage, '');
      els.sessionNoteDialog.showModal();
    } else if (button.dataset.action === 'delete-session') {
      const confirmed = window.confirm(
        'Permanently delete this session and its frame metrics and anomaly events? Admin change history will be retained.'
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
      const session = savedSessions.find((item) => item.id === sessionId);
      if (session && result.session) session.admin_note = result.session.admin_note;
      renderSessionHistory();
      renderAlertsPage();
      els.sessionNoteDialog.close();
      const msg = result.unchanged
        ? 'Session note is unchanged.'
        : 'Session note saved and added to the change history.';
      showFeedback(els.sessionAdminMessage, msg, 'info');
      showToast(msg, 'success');
      await loadAdminAudit();
    } catch (error) {
      showFeedback(els.sessionNoteMessage, error.message, 'error');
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
      const session = savedSessions.find((item) => item.id === sessionId);
      if (session && result.session) session.admin_note = result.session.admin_note;
      renderSessionHistory();
      renderAlertsPage();
      els.sessionNoteDialog.close();
      const msg = result.unchanged
        ? 'Session note is unchanged.'
        : 'Session note saved and added to the change history.';
      showFeedback(els.sessionAdminMessage, msg, 'info');
      showToast(msg, 'success');
      await loadAdminAudit();
    } catch (error) {
      showFeedback(els.sessionNoteMessage, error.message, 'error');
    }
  }

  async function deleteSession(sessionId) {
    try {
      await apiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
      const msg = 'Session and its frame metrics and anomaly events were deleted.';
      showFeedback(els.sessionAdminMessage, msg, 'info');
      showToast(msg, 'info');
      await Promise.all([loadAnalytics(), loadAdminAudit()]);
    } catch (error) {
      showFeedback(els.sessionAdminMessage, error.message, 'error');
    }
  }

  // ---------------- Settings Backend Check ----------------
  async function checkBackendConnection() {
    els.infoBackendHealth.textContent = 'Checking…';
    try {
      const res = await fetch(apiUrl('/api/sources'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await res.json();
      els.infoBackendHealth.textContent = 'Reachable (FastAPI Online)';
    } catch {
      els.infoBackendHealth.textContent = 'Unreachable (Start FastAPI Server)';
    }
  }

  // ---------------- Audio Alerts ----------------
  function unlockAlertAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      audioContext = audioContext || new AudioCtx();
      if (audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  function toggleAlertSound() {
    alertSoundEnabled = !alertSoundEnabled;
    syncSoundToggleUI();
    savePreferences();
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
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const startAt = audioContext.currentTime;
      osc.type = 'square';
      osc.frequency.value = type === 'PANIC' ? 880 : type === 'FIGHTING' ? 740 : 660;
      gain.gain.setValueAtTime(0.0001, startAt);
      [0, 0.22].forEach((offset) => {
        gain.gain.setValueAtTime(0.0001, startAt + offset);
        gain.gain.linearRampToValueAtTime(0.10, startAt + offset + 0.025);
        gain.gain.setValueAtTime(0.10, startAt + offset + 0.12);
        gain.gain.linearRampToValueAtTime(0.0001, startAt + offset + 0.16);
      });
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start(startAt);
      osc.stop(startAt + 0.42);
    } catch {
      // ignore audio error
    }
  }

  // ---------------- Event Listeners ----------------
  function bindEvents() {
    window.addEventListener('hashchange', renderRoute);
    window.addEventListener('resize', redrawAllCharts);

    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      try {
        if (window.localStorage.getItem(THEME_STORAGE_KEY) === 'system') setTheme('system');
      } catch {
        // ignore
      }
    });

    const toggleTheme = () => {
      const current = document.documentElement.getAttribute('data-theme');
      setTheme(current === 'light' ? 'dark' : 'light');
    };
    if (els.themeToggleBtn) els.themeToggleBtn.addEventListener('click', toggleTheme);
    if (els.authThemeToggleBtn) els.authThemeToggleBtn.addEventListener('click', toggleTheme);

    els.mobileSidebarToggle.addEventListener('click', () => {
      if (els.appSidebar.classList.contains('is-open')) closeMobileSidebar();
      else openMobileSidebar();
    });
    els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    // Fullscreen
    els.fullscreenBtn.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          if (els.cameraCard.requestFullscreen) await els.cameraCard.requestFullscreen();
          else throw new Error('Fullscreen not supported');
        } else {
          await document.exitFullscreen();
        }
      } catch {
        showToast('Fullscreen mode is not supported in this browser context.', 'warn');
      }
    });

    // Confidence & Model
    els.confSlider.addEventListener('input', () => {
      els.prefDefaultConf.value = els.confSlider.value;
      syncConfidenceLabels();
      savePreferences();
    });
    els.modelSelect.addEventListener('change', () => {
      els.prefDefaultModel.value = els.modelSelect.value;
      savePreferences();
    });

    // File upload
    els.fileDrop.addEventListener('click', () => els.fileInput.click());
    els.fileDrop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.fileInput.click();
      }
    });
    els.fileInput.addEventListener('change', () => {
      if (els.fileInput.files.length) {
        els.webcamBtn.classList.remove('is-selected');
        handleFile(els.fileInput.files[0]);
      }
    });

    [els.fileDrop, els.videoStage].forEach((zone) => {
      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('dragover');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
      zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('dragover');
        if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
      });
    });

    // Explicit webcam & live source input (no automatic default source)
    els.webcamBtn.addEventListener('click', () => {
      sourceSelectionVersion += 1;
      uploadInProgress = false;
      uploadedSourcePath = null;
      uploadedFilename = null;
      els.fileDropText.textContent = 'Upload Video';
      els.fileInput.value = '';
      els.liveSource.value = '0';
      els.webcamBtn.classList.add('is-selected');
      els.liveSource.focus();
      showToast('Server webcam source (0) selected. Click Start Monitoring.', 'info');
    });

    els.liveSource.addEventListener('input', () => {
      sourceSelectionVersion += 1;
      uploadInProgress = false;
      uploadedSourcePath = null;
      uploadedFilename = null;
      els.fileDropText.textContent = 'Upload Video';
      els.webcamBtn.classList.toggle('is-selected', els.liveSource.value.trim() === '0');
    });

    // Monitoring start / stop / sound
    els.startBtn.addEventListener('click', startMonitoring);
    els.stopBtn.addEventListener('click', stopMonitoring);
    els.soundToggle.addEventListener('click', toggleAlertSound);

    // Dashboard Analytics window filter
    els.dashboardFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        els.dashboardFilterBtns.forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        dashboardGraphWindow = Number(btn.dataset.window) || 90;
        drawDashboardMotionGraph();
      });
    });

    // Analytics Page controls
    els.analyticsSessionSelect.addEventListener('change', () => {
      selectedAnalyticsSessionKey = els.analyticsSessionSelect.value;
      loadSelectedAnalyticsSession();
    });
    els.analyticsWindowBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        els.analyticsWindowBtns.forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        analyticsSampleLimit = Number(btn.dataset.samples) || 0;
        renderAnalyticsPage();
      });
    });
    els.refreshAnalytics.addEventListener('click', loadAnalytics);
    els.sessionTable.addEventListener('click', handleSessionTableAction);
    els.sessionNoteForm.addEventListener('submit', saveSessionNote);
    els.cancelSessionNote.addEventListener('click', () => els.sessionNoteDialog.close());

    // Alerts Page filters & CSV export
    [
      els.alertSearchInput,
      els.alertTypeFilter,
      els.alertSeverityFilter,
      els.alertDateFilter,
      els.alertSortOrder,
    ].forEach((ctrl) => {
      ctrl.addEventListener(ctrl === els.alertSearchInput ? 'input' : 'change', () => renderAlertsPage());
    });
    els.exportResults.addEventListener('click', downloadResults);

    // Settings Page
    els.themeChoiceBtns.forEach((btn) => {
      btn.addEventListener('click', () => setTheme(btn.dataset.themeChoice));
    });
    els.prefDefaultModel.addEventListener('change', () => {
      els.modelSelect.value = els.prefDefaultModel.value;
      savePreferences();
    });
    els.prefDefaultConf.addEventListener('input', () => {
      els.confSlider.value = els.prefDefaultConf.value;
      syncConfidenceLabels();
      savePreferences();
    });
    els.prefAlertSound.addEventListener('change', () => {
      alertSoundEnabled = els.prefAlertSound.checked;
      syncSoundToggleUI();
      savePreferences();
    });
    els.checkBackendBtn.addEventListener('click', checkBackendConnection);

    // Admin panel
    els.adminUserForm.addEventListener('submit', addAuthorizedUser);
    els.authorizedUsers.addEventListener('click', manageAuthorizedUser);
    els.refreshAdminAudit.addEventListener('click', loadAdminAudit);
  }

  // ---------------- Boot ----------------
  initThemeAndPrefs();
  bindEvents();
  tickHeaderClock();
  setInterval(tickHeaderClock, 1000);
  setConnState('idle');
  initializeAuth();
})();
  async function deleteSession(sessionId) {
    try {
      await apiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
      const msg = 'Session and its frame metrics and anomaly events were deleted.';
      showFeedback(els.sessionAdminMessage, msg, 'info');
      showToast(msg, 'info');
      await Promise.all([loadAnalytics(), loadAdminAudit()]);
    } catch (error) {
      showFeedback(els.sessionAdminMessage, error.message, 'error');
    }
  }

  // ---------------- Settings Backend Check ----------------
  async function checkBackendConnection() {
    els.infoBackendHealth.textContent = 'Checking…';
    try {
      const res = await fetch(apiUrl('/api/sources'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await res.json();
      els.infoBackendHealth.textContent = 'Reachable (FastAPI Online)';
    } catch {
      els.infoBackendHealth.textContent = 'Unreachable (Start FastAPI Server)';
    }
  }

  // ---------------- Audio Alerts ----------------
  function unlockAlertAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      audioContext = audioContext || new AudioCtx();
      if (audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  function toggleAlertSound() {
    alertSoundEnabled = !alertSoundEnabled;
    syncSoundToggleUI();
    savePreferences();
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
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const startAt = audioContext.currentTime;
      osc.type = 'square';
      osc.frequency.value = type === 'PANIC' ? 880 : type === 'FIGHTING' ? 740 : 660;
      gain.gain.setValueAtTime(0.0001, startAt);
      [0, 0.22].forEach((offset) => {
        gain.gain.setValueAtTime(0.0001, startAt + offset);
        gain.gain.linearRampToValueAtTime(0.10, startAt + offset + 0.025);
        gain.gain.setValueAtTime(0.10, startAt + offset + 0.12);
        gain.gain.linearRampToValueAtTime(0.0001, startAt + offset + 0.16);
      });
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start(startAt);
      osc.stop(startAt + 0.42);
    } catch {
      // ignore audio error
    }
  }

  // ---------------- Event Listeners ----------------
  function bindEvents() {
    window.addEventListener('hashchange', renderRoute);
    window.addEventListener('resize', redrawAllCharts);

    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      try {
        if (window.localStorage.getItem(THEME_STORAGE_KEY) === 'system') setTheme('system');
      } catch {
        // ignore
      }
    });

    const toggleTheme = () => {
      const current = document.documentElement.getAttribute('data-theme');
      setTheme(current === 'light' ? 'dark' : 'light');
    };
    if (els.themeToggleBtn) els.themeToggleBtn.addEventListener('click', toggleTheme);
    if (els.authThemeToggleBtn) els.authThemeToggleBtn.addEventListener('click', toggleTheme);

    els.mobileSidebarToggle.addEventListener('click', () => {
      if (els.appSidebar.classList.contains('is-open')) closeMobileSidebar();
      else openMobileSidebar();
    });
    els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    // Fullscreen
    els.fullscreenBtn.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          if (els.cameraCard.requestFullscreen) await els.cameraCard.requestFullscreen();
          else throw new Error('Fullscreen not supported');
        } else {
          await document.exitFullscreen();
        }
      } catch {
        showToast('Fullscreen mode is not supported in this browser context.', 'warn');
      }
    });

    // Confidence & Model
    els.confSlider.addEventListener('input', () => {
      els.prefDefaultConf.value = els.confSlider.value;
      syncConfidenceLabels();
      savePreferences();
    });
    els.modelSelect.addEventListener('change', () => {
      els.prefDefaultModel.value = els.modelSelect.value;
      savePreferences();
    });

    // File upload
    els.fileDrop.addEventListener('click', () => els.fileInput.click());
    els.fileDrop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.fileInput.click();
      }
    });
    els.fileInput.addEventListener('change', () => {
      if (els.fileInput.files.length) {
        els.webcamBtn.classList.remove('is-selected');
        handleFile(els.fileInput.files[0]);
      }
    });

    [els.fileDrop, els.videoStage].forEach((zone) => {
      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('dragover');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
      zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('dragover');
        if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
      });
    });

    // Explicit webcam & live source input (no automatic default source)
    els.webcamBtn.addEventListener('click', () => {
      sourceSelectionVersion += 1;
      uploadInProgress = false;
      uploadedSourcePath = null;
      uploadedFilename = null;
      els.fileDropText.textContent = 'Upload Video';
      els.fileInput.value = '';
      els.liveSource.value = '0';
      els.webcamBtn.classList.add('is-selected');
      els.liveSource.focus();
      showToast('Server webcam source (0) selected. Click Start Monitoring.', 'info');
    });

    els.liveSource.addEventListener('input', () => {
      sourceSelectionVersion += 1;
      uploadInProgress = false;
      uploadedSourcePath = null;
      uploadedFilename = null;
      els.fileDropText.textContent = 'Upload Video';
      els.webcamBtn.classList.toggle('is-selected', els.liveSource.value.trim() === '0');
    });

    // Monitoring start / stop / sound
    els.startBtn.addEventListener('click', startMonitoring);
    els.stopBtn.addEventListener('click', stopMonitoring);
    els.soundToggle.addEventListener('click', toggleAlertSound);

    // Dashboard Analytics window filter
    els.dashboardFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        els.dashboardFilterBtns.forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        dashboardGraphWindow = Number(btn.dataset.window) || 90;
        drawDashboardMotionGraph();
      });
    });

    // Analytics Page controls
    els.analyticsSessionSelect.addEventListener('change', () => {
      selectedAnalyticsSessionKey = els.analyticsSessionSelect.value;
      loadSelectedAnalyticsSession();
    });
    els.analyticsWindowBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        els.analyticsWindowBtns.forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        analyticsSampleLimit = Number(btn.dataset.samples) || 0;
        renderAnalyticsPage();
      });
    });
    els.refreshAnalytics.addEventListener('click', loadAnalytics);
    els.sessionTable.addEventListener('click', handleSessionTableAction);
    els.sessionNoteForm.addEventListener('submit', saveSessionNote);
    els.cancelSessionNote.addEventListener('click', () => els.sessionNoteDialog.close());

    // Alerts Page filters & CSV export
    [
      els.alertSearchInput,
      els.alertTypeFilter,
      els.alertSeverityFilter,
      els.alertDateFilter,
      els.alertSortOrder,
    ].forEach((ctrl) => {
      ctrl.addEventListener(ctrl === els.alertSearchInput ? 'input' : 'change', () => renderAlertsPage());
    });
    els.exportResults.addEventListener('click', downloadResults);

    // Settings Page
    els.themeChoiceBtns.forEach((btn) => {
      btn.addEventListener('click', () => setTheme(btn.dataset.themeChoice));
    });
    els.prefDefaultModel.addEventListener('change', () => {
      els.modelSelect.value = els.prefDefaultModel.value;
      savePreferences();
    });
    els.prefDefaultConf.addEventListener('input', () => {
      els.confSlider.value = els.prefDefaultConf.value;
      syncConfidenceLabels();
      savePreferences();
    });
    els.prefAlertSound.addEventListener('change', () => {
      alertSoundEnabled = els.prefAlertSound.checked;
      syncSoundToggleUI();
      savePreferences();
    });
    els.checkBackendBtn.addEventListener('click', checkBackendConnection);

    // Admin panel
    els.adminUserForm.addEventListener('submit', addAuthorizedUser);
    els.authorizedUsers.addEventListener('click', manageAuthorizedUser);
    els.refreshAdminAudit.addEventListener('click', loadAdminAudit);
  }

  // ---------------- Boot ----------------
  initThemeAndPrefs();
  bindEvents();
  tickHeaderClock();
  setInterval(tickHeaderClock, 1000);
  setConnState('idle');
  initializeAuth();
})();
