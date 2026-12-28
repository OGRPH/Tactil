import { renderIconHTML, escapeHtml } from './icons.js?v=8';

const state = {
  config: null,
  profileId: null,
  pageIndex: 0,
  folderStack: [], // array of folder objects { name, buttons }
  audio: { master_volume: 0, master_muted: false, mic_muted: false, output_device: '' },
  appSessions: [],
  nowPlaying: { available: false, title: '', artist: '', status: 'stopped', is_playing: false },
  metrics: { cpu_pct: 0, ram_pct: 0, ram_used_gb: 0, ram_total_gb: 0, gpu_pct: 0, gpu_temp_c: 0, gpu_available: false, net_down_mbps: 0, net_up_mbps: 0 },
  timers: {},
  obs: { connected: false, current_scene: '', recording: false, streaming: false, replay_active: false, input_mutes: {} },
  toggles: {},
  ws: null,
  reconnectTimer: null,
  pingTimer: null,
  latencyMs: null,
  pinBuffer: '',
  reqCounter: 0,
  isSwiping: false,
  profileLocked: false,
  layoutCols: 5,
  layoutRows: 3,
};

const els = {
  statusBar: document.getElementById('statusBar'),
  connPill: document.getElementById('connPill'),
  connText: document.getElementById('connText'),
  deckShell: document.getElementById('deckShell'),
  hostSelect: document.getElementById('hostSelect'),
  profileSelect: document.getElementById('profileSelect'),
  profileLockBtn: document.getElementById('profileLockBtn'),
  folderBreadcrumb: document.getElementById('folderBreadcrumb'),
  micPill: document.getElementById('micPill'),
  volPill: document.getElementById('volPill'),
  editorLinkBtn: document.getElementById('editorLinkBtn'),
  fullscreenBtn: document.getElementById('fullscreenBtn'),
  gridStage: document.getElementById('gridStage'),
  pagesViewport: document.getElementById('pagesViewport'),
  pagesTrack: document.getElementById('pagesTrack'),
  pageFooter: document.getElementById('pageFooter'),
  globalDockBar: document.getElementById('globalDockBar'),
  pageDots: document.getElementById('pageDots'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),
  pairOverlay: document.getElementById('pairOverlay'),
  pinDisplay: document.getElementById('pinDisplay'),
  pinKeypad: document.getElementById('pinKeypad'),
  pairError: document.getElementById('pairError'),
  toastContainer: document.getElementById('toastContainer'),
};

function showToast(msg, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = msg;
  els.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

// Clean up any legacy localStorage tokens from earlier versions (auth now uses HttpOnly cookies)
try {
  localStorage.removeItem('tactil_token');
  localStorage.removeItem('tactil_token');
} catch {}

// Prevent iOS Safari pinch/double-tap zoom
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
let lastTouchEnd = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 280) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  },
  { passive: false }
);

// Register Service Worker for mobile/tablet PWA on LAN only (never on localhost Desktop App)
if ('serviceWorker' in navigator) {
  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  if (isLocalHost) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    }).catch(() => {});
    if ('caches' in window) {
      caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
    }
  } else {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

// ---------- Pairing & Auth ----------

async function pairWithPin(pin) {
  els.pairError.textContent = '';
  try {
    const resp = await fetch('/api/pair', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tactil-Request': '1',
      },
      body: JSON.stringify({ pin }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      els.pairError.textContent = err.detail || 'Invalid PIN';
      state.pinBuffer = '';
      renderPinDisplay();
      return false;
    }
    await resp.json();
    els.pairOverlay.classList.add('hidden');
    // Remove ?pin= from address bar for cleanliness
    if (window.location.search.includes('pin=')) {
      window.history.replaceState({}, '', '/');
    }
    connectWebSocket();
    return true;
  } catch {
    els.pairError.textContent = 'Cannot reach server on LAN';
    return false;
  }
}

function renderPinDisplay() {
  const boxes = els.pinDisplay.querySelectorAll('.pin-digit');
  boxes.forEach((box, i) => {
    const ch = state.pinBuffer[i] || '';
    box.textContent = ch ? '•' : '';
    box.classList.toggle('filled', Boolean(ch));
  });
}

els.pinKeypad.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('.pin-key');
  if (!btn) return;
  e.preventDefault();
  const digit = btn.dataset.digit;
  const action = btn.dataset.action;
  if (digit !== undefined && state.pinBuffer.length < 6) {
    state.pinBuffer += digit;
    renderPinDisplay();
    if (state.pinBuffer.length === 6) {
      pairWithPin(state.pinBuffer);
    }
  } else if (action === 'back') {
    state.pinBuffer = state.pinBuffer.slice(0, -1);
    renderPinDisplay();
  } else if (action === 'submit' && state.pinBuffer.length > 0) {
    pairWithPin(state.pinBuffer);
  }
});

async function bootstrap() {
  // Check for QR auto-pair ?pin=XXXXXX
  const params = new URLSearchParams(window.location.search);
  const urlPin = params.get('pin');
  if (urlPin) {
    const ok = await pairWithPin(urlPin);
    if (ok) return;
  }

  try {
    const resp = await fetch('/api/info');
    const info = await resp.json();
    if (els.editorLinkBtn) {
      els.editorLinkBtn.classList.toggle('hidden', !info.is_localhost);
    }
    if (!info.authenticated) {
      els.pairOverlay.classList.remove('hidden');
      renderPinDisplay();
      return;
    }
    connectWebSocket();
  } catch {
    setConnStatus('disconnected', 'Offline');
    setTimeout(bootstrap, 2000);
  }
}

// ---------- WebSocket Connection ----------

function setConnStatus(status, label) {
  els.connPill.className = `conn-pill ${status}`;
  els.connText.textContent = label;
}

function connectWebSocket() {
  if (state.ws) {
    try { state.ws.close(); } catch {}
  }
  clearTimeout(state.reconnectTimer);
  clearInterval(state.pingTimer);

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  state.ws = ws;
  setConnStatus('', 'Connecting');

  ws.onopen = () => {
    setConnStatus('connected', 'Live');
    // Protocol v2 capability handshake
    try {
      ws.send(JSON.stringify({
        type: 'hello',
        protocol: 2,
        device_id: `${navigator.platform || 'web'}-${window.innerWidth}x${window.innerHeight}`,
        capabilities: {
          touch_grid: true,
          long_press: true,
          encoders: 0,
          touch_strip: false,
          haptics: 'visual',
        },
      }));
    } catch {}
    state.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      }
    }, 5000);
    ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
  };

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'pong' && msg.ts) {
      state.latencyMs = Math.max(1, Math.round(performance.now() - msg.ts));
      setConnStatus('connected', `${state.latencyMs} ms`);
      return;
    }
    if (msg.type === 'init') {
      state.config = msg.config;
      state.audio = msg.audio || state.audio;
      state.appSessions = msg.app_sessions || [];
      state.nowPlaying = msg.now_playing || state.nowPlaying;
      state.metrics = msg.metrics || state.metrics;
      state.timers = msg.timers || {};
      state.obs = msg.obs || state.obs;
      state.toggles = msg.toggles || {};
      ensureValidProfile();
      renderAll();
      return;
    }
    if (msg.type === 'config_updated') {
      state.config = msg.config;
      ensureValidProfile();
      // Keep folder stack valid
      state.folderStack = [];
      renderAll();
      showToast('Deck updated');
      return;
    }
    if (msg.type === 'state_update') {
      if (msg.audio) state.audio = msg.audio;
      if (msg.app_sessions) state.appSessions = msg.app_sessions;
      if (msg.now_playing) state.nowPlaying = msg.now_playing;
      if (msg.metrics) state.metrics = msg.metrics;
      if (msg.timers) state.timers = msg.timers;
      if (msg.obs) state.obs = msg.obs;
      if (msg.toggles) state.toggles = msg.toggles;
      updateStatusPills();
      updateDynamicVisuals();
      return;
    }
    if (msg.type === 'obs_update') {
      if (msg.obs) state.obs = msg.obs;
      updateDynamicVisuals();
      return;
    }
    if (msg.type === 'auto_switch_profile') {
      if (state.profileLocked) return;
      if (msg.profile_id && msg.profile_id !== state.profileId) {
        const exists = getProfiles().some((p) => p.id === msg.profile_id);
        if (exists) {
          state.profileId = msg.profile_id;
          state.pageIndex = 0;
          state.folderStack = [];
          renderAll();
          const prof = getCurrentProfile();
          showToast(`Auto: ${prof?.name || ''}`);
        }
      }
      return;
    }
    if (msg.type === 'trigger_result') {
      const keyEl = els.pagesTrack.querySelector(`[data-btn-id="${CSS.escape(msg.button_id || '')}"]`);
      if (keyEl) {
        keyEl.classList.remove('flash-ok', 'flash-err');
        void keyEl.offsetWidth;
        keyEl.classList.add(msg.ok ? 'flash-ok' : 'flash-err');
      }
      if (msg.warning) {
        showToast(msg.warning, true);
      } else if (!msg.ok && msg.error) {
        showToast(msg.error, true);
      }
    }
  };

  ws.onclose = (ev) => {
    clearInterval(state.pingTimer);
    if (ev.code === 4401) {
      els.pairOverlay.classList.remove('hidden');
      renderPinDisplay();
      return;
    }
    setConnStatus('disconnected', 'Reconnecting');
    state.reconnectTimer = setTimeout(connectWebSocket, 1200);
  };
}

// ---------- Profile / Page / Folder State ----------

function getProfiles() {
  return state.config?.profiles || [];
}

function getCurrentProfile() {
  return getProfiles().find((p) => p.id === state.profileId) || getProfiles()[0] || null;
}

function ensureValidProfile() {
  const profiles = getProfiles();
  if (!profiles.length) return;
  if (!state.profileId || !profiles.some((p) => p.id === state.profileId)) {
    const defId = state.config?.settings?.default_profile_id;
    state.profileId = profiles.some((p) => p.id === defId) ? defId : profiles[0].id;
    state.pageIndex = 0;
  }
  const prof = getCurrentProfile();
  if (prof && state.pageIndex >= (prof.pages?.length || 1)) {
    state.pageIndex = 0;
  }
}

function findAppSession(appName) {
  if (!appName || appName === '__active__') return null;
  const q = appName.toLowerCase();
  return (state.appSessions || []).find(
    (s) => s.process.toLowerCase() === q || s.process.toLowerCase() === `${q}.exe` || s.process.toLowerCase().includes(q)
  );
}

function isToggleActive(btn) {
  if (!btn || btn.type !== 'toggle') return false;
  const binding = btn.state_binding || 'custom';
  if (binding === 'mic_mute') return Boolean(state.audio?.mic_muted);
  if (binding === 'master_mute') return Boolean(state.audio?.master_muted);
  if (binding === 'obs_record') return Boolean(state.obs?.recording);
  if (binding === 'obs_stream') return Boolean(state.obs?.streaming);
  if (binding === 'obs_replay') return Boolean(state.obs?.replay_active);
  if (binding === 'obs_scene') {
    const target = btn.action?.scene_name || '';
    return Boolean(target && state.obs?.current_scene === target);
  }
  if (binding === 'obs_mute') {
    const inp = btn.action?.input_name || '';
    return Boolean(inp && state.obs?.input_mutes?.[inp]);
  }
  if (binding === 'app_mute') {
    const sess = findAppSession(btn.action?.app);
    return Boolean(sess?.muted);
  }
  return Boolean(state.toggles?.[btn.id]);
}

function formatTimer(sec) {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

// ---------- Rendering ----------

function renderAll() {
  const settings = state.config?.settings || {};
  const rawTheme = settings.ui_theme || 'light';
  const uiTheme = rawTheme === 'dark' || rawTheme === 'obsidian' || rawTheme === 'liquid-glass' ? 'dark' : 'light';
  document.documentElement.dataset.theme = uiTheme;
  els.statusBar.classList.toggle('hidden', settings.show_status_bar === false);
  if (settings.bg_color && settings.bg_color !== '#09090b') {
    document.documentElement.style.setProperty('--canvas-bg', settings.bg_color);
  } else {
    document.documentElement.style.removeProperty('--canvas-bg');
  }
  document.documentElement.style.setProperty('--btn-gap', `${settings.button_gap_px ?? 12}px`);
  document.documentElement.style.setProperty('--btn-radius', `${settings.button_radius_px ?? 18}px`);

  renderHostSelect();
  renderProfileSelect();
  updateStatusPills();
  renderPageFooter();
  renderGrid();
  renderGlobalDock();
}

function renderHostSelect() {
  if (!els.hostSelect) return;
  const hosts = (state.config?.settings?.hosts || []).filter((h) => h && h.url);
  if (!hosts.length) {
    els.hostSelect.classList.add('hidden');
    els.deckShell?.classList.remove('multi-host-active');
    return;
  }
  const curOrigin = window.location.origin;
  const currentHost = hosts.find((h) => h.url.replace(/\/+$/, '') === curOrigin);
  if (currentHost?.color && els.deckShell) {
    els.deckShell.style.setProperty('--host-accent', currentHost.color);
    els.deckShell.classList.add('multi-host-active');
  }
  const opts = [
    `<option value="${escapeHtml(curOrigin)}" ${!currentHost ? 'selected' : ''}>This Host</option>`,
    ...hosts.map(
      (h) =>
        `<option value="${escapeHtml(h.url.replace(/\/+$/, ''))}" ${currentHost?.id === h.id ? 'selected' : ''}>🖥 ${escapeHtml(h.name || h.url)}</option>`
    ),
  ];
  els.hostSelect.innerHTML = opts.join('');
  els.hostSelect.classList.remove('hidden');
}

if (els.hostSelect) {
  els.hostSelect.addEventListener('change', (e) => {
    const target = (e.target.value || '').trim();
    if (target && target !== window.location.origin && /^https?:\/\//i.test(target)) {
      window.location.href = target;
    }
  });
}

function resolveButtonWithTemplate(btn) {
  if (!btn || !btn.template_id) return btn;
  const tpl = (state.config?.templates || []).find((t) => t.id === btn.template_id);
  if (!tpl) return btn;
  return {
    ...btn,
    color: btn.color || tpl.color,
    active_color: btn.active_color || tpl.active_color,
    text_color: btn.text_color || tpl.text_color,
    icon_fit: btn.icon_fit || tpl.icon_fit,
  };
}

function getActiveGlobalLayer() {
  const prof = getCurrentProfile();
  const layers = state.config?.global_layers || [];
  return layers.find(
    (l) => l && l.enabled && !(l.excluded_profiles || []).includes(prof?.id)
  ) || null;
}

function renderGlobalDock() {
  if (!els.globalDockBar) return;
  const layer = getActiveGlobalLayer();
  if (!layer) {
    els.globalDockBar.classList.add('hidden');
    els.globalDockBar.innerHTML = '';
    return;
  }
  const entries = Object.entries(layer.buttons || {})
    .filter(([, b]) => Boolean(b))
    .sort(([a], [b]) => Number(a) - Number(b));
  if (!entries.length) {
    els.globalDockBar.classList.add('hidden');
    els.globalDockBar.innerHTML = '';
    return;
  }
  els.globalDockBar.classList.remove('hidden');
  els.globalDockBar.innerHTML = '';
  entries.forEach(([slot, btn]) => {
    const el = document.createElement('button');
    el.className = 'deck-key';
    el.dataset.slot = String(slot);
    el.dataset.btnId = btn.id;
    applyButtonVisuals(el, btn);
    attachKeyEvents(el, btn, false);
    els.globalDockBar.appendChild(el);
  });
}

function renderProfileSelect() {
  const profiles = getProfiles();
  els.profileSelect.innerHTML = profiles
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === state.profileId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');

  if (state.folderStack.length > 0) {
    const path = state.folderStack.map((f) => f.name || 'Folder').join(' / ');
    els.folderBreadcrumb.textContent = `/ ${path}`;
    els.folderBreadcrumb.classList.remove('hidden');
  } else {
    els.folderBreadcrumb.classList.add('hidden');
  }
}

function updateStatusPills() {
  const micMuted = Boolean(state.audio?.mic_muted);
  els.micPill.textContent = micMuted ? 'Mic Muted' : 'Mic Live';
  els.micPill.classList.toggle('muted', micMuted);

  const volMuted = Boolean(state.audio?.master_muted);
  const vol = state.audio?.master_volume ?? 0;
  els.volPill.textContent = volMuted ? 'Audio Muted' : `Vol ${vol}%`;
  els.volPill.classList.toggle('muted', volMuted);
}

function computeAdaptiveLayout(baseCols, baseRows, stageW, stageH, configuredGap, configuredRadius) {
  const totalSlots = Math.max(1, baseCols * baseRows);
  if (!stageW || !stageH || stageW < 40 || stageH < 40) {
    return { cols: baseCols, rows: baseRows, gap: configuredGap, radius: configuredRadius, cellW: 100, cellH: 100, scrollable: false };
  }

  const evalCandidate = (c, r) => {
    const roughCell = Math.min(stageW / c, stageH / r);
    const gap = Math.min(configuredGap, Math.max(4, Math.round(roughCell * 0.085)));
    const cellW = (stageW - gap * (c - 1)) / c;
    const cellH = (stageH - gap * (r - 1)) / r;
    const minDim = Math.min(cellW, cellH);
    const ratio = Math.max(cellW / Math.max(1, cellH), cellH / Math.max(1, cellW));
    const waste = c * r - totalSlots;
    return { cols: c, rows: r, gap, cellW, cellH, minDim, ratio, waste, scrollable: false };
  };

  const nativeCand = evalCandidate(baseCols, baseRows);
  const swappedCand = baseCols !== baseRows ? evalCandidate(baseRows, baseCols) : nativeCand;

  // Prefer the profile's native or orientation-swapped grid whenever buttons fit comfortably
  let best = null;
  const nativeOk = nativeCand.minDim >= 52 && nativeCand.ratio <= 2.25;
  const swappedOk = swappedCand.minDim >= 52 && swappedCand.ratio <= 2.25;

  if (nativeOk || swappedOk) {
    if (nativeOk && swappedOk) {
      best = swappedCand.minDim > nativeCand.minDim * 1.08 ? swappedCand : nativeCand;
    } else {
      best = nativeOk ? nativeCand : swappedCand;
    }
  } else if (totalSlots <= 64) {
    // Screen aspect ratio or size is tight: find best-fit (cols, rows)
    const maxWaste = Math.max(2, Math.floor(totalSlots * 0.25));
    let bestScore = -Infinity;
    for (let c = 1; c <= totalSlots; c++) {
      const r = Math.ceil(totalSlots / c);
      if (c * r - totalSlots > maxWaste) continue;
      const cand = evalCandidate(c, r);
      const score = (cand.minDim / Math.pow(cand.ratio, 0.28)) * (1 - 0.03 * cand.waste);
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
  }

  // If even the best non-scrolling fit would make tiles too small to tap (< 48px), enable smooth vertical scroll
  if (!best || best.minDim < 48) {
    const gap = Math.min(configuredGap, 8);
    const maxComfortCols = Math.max(1, Math.floor((stageW + gap) / (62 + gap)));
    const cols = Math.max(1, Math.min(baseCols, maxComfortCols));
    const rows = Math.ceil(totalSlots / cols);
    const cellW = (stageW - gap * (cols - 1)) / cols;
    const cellH = Math.max(60, Math.min(115, Math.round(cellW * 0.92)));
    const radius = Math.min(configuredRadius, Math.max(8, Math.round(Math.min(cellW, cellH) * 0.2)));
    return { cols, rows, gap, radius, cellW, cellH, minDim: Math.min(cellW, cellH), scrollable: true };
  }

  const minCell = Math.max(28, Math.min(best.cellW, best.cellH));
  const radius = Math.min(configuredRadius, Math.max(8, Math.round(minCell * 0.2)));
  return { ...best, radius, scrollable: false };
}

function applyAdaptiveSizing(prof) {
  const settings = state.config?.settings || {};
  const configuredGap = settings.button_gap_px ?? 12;
  const configuredRadius = settings.button_radius_px ?? 18;
  const baseCols = prof.cols || 5;
  const baseRows = prof.rows || 3;

  const rect = els.pagesViewport.getBoundingClientRect();
  const stageW = rect.width || els.gridStage.clientWidth || window.innerWidth;
  const stageH = rect.height || els.gridStage.clientHeight || window.innerHeight;

  const layout = computeAdaptiveLayout(baseCols, baseRows, stageW, stageH, configuredGap, configuredRadius);
  state.layoutCols = layout.cols;
  state.layoutRows = layout.rows;

  const minCell = Math.max(32, Math.min(layout.cellW, layout.cellH));
  const padY = Math.max(3, Math.min(10, Math.round(minCell * 0.085)));
  const padX = Math.max(3, Math.min(8, Math.round(minCell * 0.075)));
  const keyGap = Math.max(2, Math.min(8, Math.round(minCell * 0.065)));
  const iconPx = Math.max(16, Math.min(54, Math.round(minCell * 0.42)));
  const emojiPx = Math.max(16, Math.min(44, Math.round(minCell * 0.38)));
  const labelPx = Math.max(9, Math.min(15, Math.round(minCell * 0.145)));
  const metricPx = Math.max(12, Math.min(30, Math.round(minCell * 0.26)));
  const subPx = Math.max(8, Math.min(13, Math.round(minCell * 0.115)));

  const s = els.gridStage.style;
  s.setProperty('--btn-gap', `${layout.gap}px`);
  s.setProperty('--btn-radius', `${layout.radius}px`);
  s.setProperty('--key-pad', `${padY}px ${padX}px`);
  s.setProperty('--key-gap', `${keyGap}px`);
  s.setProperty('--key-icon-size', `${iconPx}px`);
  s.setProperty('--key-icon-min', `${Math.min(16, iconPx)}px`);
  s.setProperty('--key-icon-max', `${iconPx}px`);
  s.setProperty('--key-emoji-size', `${emojiPx}px`);
  s.setProperty('--key-label-size', `${labelPx}px`);
  s.setProperty('--key-metric-size', `${metricPx}px`);
  s.setProperty('--key-sub-size', `${subPx}px`);
  s.setProperty('--scroll-row-h', `${Math.round(layout.cellH)}px`);

  els.pagesTrack.querySelectorAll('.deck-page').forEach((pageEl) => {
    pageEl.classList.toggle('scrollable', Boolean(layout.scrollable));
  });

  els.pagesTrack.querySelectorAll('.deck-grid').forEach((grid) => {
    grid.style.setProperty('--cols', String(layout.cols));
    grid.style.setProperty('--rows', String(layout.rows));
  });

  return layout;
}

function buildGridElement(buttonsMap, totalSlots, inFolder, cols, rows) {
  const grid = document.createElement('div');
  grid.className = 'deck-grid';
  grid.style.setProperty('--cols', String(cols));
  grid.style.setProperty('--rows', String(rows));

  for (let i = 0; i < totalSlots; i++) {
    // Slot 0 inside a folder is always the automatic Back button
    if (inFolder && i === 0) {
      const backBtn = document.createElement('button');
      backBtn.className = 'deck-key';
      backBtn.style.setProperty('--key-bg', '#27272a');
      backBtn.style.setProperty('--key-fg', '#ffffff');
      backBtn.dataset.slot = '0';
      backBtn.dataset.special = 'back';
      backBtn.innerHTML = `
        <div class="btn-icon-wrap">${renderIconHTML({ type: 'svg', value: 'arrow-left' })}</div>
        <div class="btn-label">Back</div>
      `;
      attachKeyEvents(backBtn, null, true);
      grid.appendChild(backBtn);
      continue;
    }

    const btn = buttonsMap[String(i)];
    if (!btn) {
      const empty = document.createElement('div');
      empty.className = 'deck-key empty';
      empty.dataset.slot = String(i);
      grid.appendChild(empty);
      continue;
    }

    const el = document.createElement('button');
    el.className = 'deck-key';
    el.dataset.slot = String(i);
    el.dataset.btnId = btn.id;
    const colSpan = Math.max(1, Math.min(cols, Number(btn.col_span) || 1));
    const rowSpan = Math.max(1, Math.min(rows, Number(btn.row_span) || 1));
    if (colSpan > 1) el.style.gridColumn = `span ${colSpan}`;
    if (rowSpan > 1) el.style.gridRow = `span ${rowSpan}`;
    applyButtonVisuals(el, btn);
    attachKeyEvents(el, btn, false);
    grid.appendChild(el);
  }

  return grid;
}

function setTrackOffset(px, animate = false) {
  els.pagesTrack.classList.toggle('animating', animate);
  els.pagesTrack.style.transform = `translate3d(${px}px, 0, 0)`;
}

function goToPage(index, animate = true) {
  const prof = getCurrentProfile();
  const pages = prof?.pages || [];
  if (!pages.length || state.folderStack.length > 0) return;

  const clamped = Math.max(0, Math.min(pages.length - 1, index));
  state.pageIndex = clamped;
  const pageW = els.pagesViewport.clientWidth || els.gridStage.clientWidth || window.innerWidth;
  setTrackOffset(-clamped * pageW, animate);
  renderPageFooter();
}

function renderGrid() {
  const prof = getCurrentProfile();
  if (!prof) return;

  const layout = applyAdaptiveSizing(prof);
  const totalSlots = (prof.cols || 5) * (prof.rows || 3);
  const inFolder = state.folderStack.length > 0;
  const fragment = document.createDocumentFragment();

  if (inFolder) {
    const folderButtons = state.folderStack[state.folderStack.length - 1].buttons || {};
    const pageEl = document.createElement('div');
    pageEl.className = `deck-page${layout.scrollable ? ' scrollable' : ''}`;
    pageEl.appendChild(buildGridElement(folderButtons, totalSlots, true, layout.cols, layout.rows));
    fragment.appendChild(pageEl);
    els.pagesTrack.innerHTML = '';
    els.pagesTrack.appendChild(fragment);
    setTrackOffset(0, false);
    return;
  }

  const pages = prof.pages?.length ? prof.pages : [{ buttons: {} }];
  if (state.pageIndex >= pages.length) state.pageIndex = 0;

  pages.forEach((pg, idx) => {
    const pageEl = document.createElement('div');
    pageEl.className = `deck-page${layout.scrollable ? ' scrollable' : ''}`;
    pageEl.dataset.pageIndex = String(idx);
    pageEl.appendChild(buildGridElement(pg.buttons || {}, totalSlots, false, layout.cols, layout.rows));
    fragment.appendChild(pageEl);
  });

  els.pagesTrack.innerHTML = '';
  els.pagesTrack.appendChild(fragment);

  const pageW = els.pagesViewport.clientWidth || els.gridStage.clientWidth || window.innerWidth;
  setTrackOffset(-state.pageIndex * pageW, false);
}

function applyButtonVisuals(el, btn) {
  const fg = btn.text_color || '#ffffff';
  el.style.setProperty('--key-fg', fg);
  el.classList.remove('is-active', 'timer-running', 'timer-finished');

  // 1. Live System Monitor / Now Playing / Clock Widgets
  if (btn.type === 'widget') {
    el.style.setProperty('--key-bg', btn.color || '#172554');
    const kind = btn.widget_kind || 'cpu';
    const m = state.metrics || {};

    if (kind === 'cpu') {
      const pct = m.cpu_pct ?? 0;
      el.innerHTML = `
        <div class="metric-sub">${escapeHtml(btn.label || 'CPU')}</div>
        <div class="metric-value">${pct}%</div>
        <div class="metric-bar-track"><div class="metric-bar-fill ${pct >= 80 ? 'hot' : ''}" style="width:${pct}%"></div></div>
      `;
      return;
    }
    if (kind === 'ram') {
      const pct = m.ram_pct ?? 0;
      const sub = m.ram_total_gb ? `${m.ram_used_gb}/${m.ram_total_gb}G` : 'RAM';
      el.innerHTML = `
        <div class="metric-sub">${escapeHtml(btn.label || 'RAM')} · ${sub}</div>
        <div class="metric-value">${pct}%</div>
        <div class="metric-bar-track"><div class="metric-bar-fill ${pct >= 85 ? 'hot' : ''}" style="width:${pct}%"></div></div>
      `;
      return;
    }
    if (kind === 'gpu') {
      const pct = m.gpu_pct ?? 0;
      const temp = m.gpu_available ? `${m.gpu_temp_c}°C` : 'N/A';
      el.innerHTML = `
        <div class="metric-sub">${escapeHtml(btn.label || 'GPU')} · ${temp}</div>
        <div class="metric-value">${m.gpu_available ? `${pct}%` : '--'}</div>
        <div class="metric-bar-track"><div class="metric-bar-fill ${m.gpu_temp_c >= 80 ? 'hot' : ''}" style="width:${pct}%"></div></div>
      `;
      return;
    }
    if (kind === 'net') {
      el.innerHTML = `
        <div class="metric-sub">${escapeHtml(btn.label || 'Network')}</div>
        <div class="metric-value" style="font-size:clamp(14px,2.2vw,22px);">↓ ${m.net_down_mbps ?? 0}M</div>
        <div class="metric-sub">↑ ${m.net_up_mbps ?? 0} Mbps</div>
      `;
      return;
    }
    if (kind === 'clock') {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
      el.innerHTML = `
        <div class="metric-sub">${dateStr}</div>
        <div class="metric-value">${timeStr}</div>
      `;
      return;
    }
    if (kind === 'now_playing') {
      const np = state.nowPlaying || {};
      const title = np.title || 'Nothing Playing';
      const artist = np.artist || (np.available ? np.status : 'Tap to Play');
      const statusIcon = np.is_playing ? '▶' : '⏸';
      el.classList.toggle('is-active', Boolean(np.is_playing));
      el.innerHTML = `
        <div class="metric-sub">${statusIcon} ${escapeHtml(btn.label || 'Now Playing')}</div>
        <div class="np-title">${escapeHtml(title)}</div>
        <div class="np-artist">${escapeHtml(artist)}</div>
      `;
      return;
    }
  }

  // 2. Live Countdown / Pomodoro Timer
  if (btn.type === 'timer') {
    const dur = Number(btn.duration_sec || btn.action?.duration_sec || 300);
    const t = state.timers?.[btn.id];
    const rem = t ? t.remaining_sec : dur;
    const running = Boolean(t?.running);
    const finished = Boolean(t?.finished);
    el.style.setProperty('--key-bg', btn.color || '#9a3412');
    el.classList.toggle('timer-running', running);
    el.classList.toggle('timer-finished', finished);
    el.innerHTML = `
      <div class="metric-sub">${escapeHtml(btn.label || 'Timer')}</div>
      <div class="metric-value">${finished ? 'DONE!' : formatTimer(rem)}</div>
      <div class="metric-sub">${running ? 'Tap to Pause' : finished ? 'Tap to Reset' : 'Tap to Start'}</div>
    `;
    return;
  }

  // 2b. Hardware-Abstracted Rotary Encoder / Dial (graceful touch degradation)
  if (btn.type === 'encoder') {
    const resolved = resolveButtonWithTemplate(btn);
    el.style.setProperty('--key-bg', resolved.color || '#1e293b');
    el.style.setProperty('--key-fg', resolved.text_color || '#ffffff');
    el.innerHTML = `
      <div class="encoder-split">
        <span class="encoder-zone" data-step="-1">−</span>
        <div class="encoder-center" data-step="0">
          ${resolved.icon?.value ? `<div class="btn-icon-wrap" style="width:20px;height:20px;">${renderIconHTML(resolved.icon)}</div>` : ''}
          <div class="btn-label">${escapeHtml(resolved.label || 'Dial')}</div>
        </div>
        <span class="encoder-zone" data-step="1">+</span>
      </div>
    `;
    return;
  }

  // 3. Standard Action / Toggle / Folder
  const resolved = resolveButtonWithTemplate(btn);
  const active = isToggleActive(resolved);
  const bg = active ? (resolved.active_color || resolved.color || '#dc2626') : (resolved.color || '#18181b');
  const label = active ? (resolved.active_label || resolved.label || '') : (resolved.label || '');
  const icon = active ? (resolved.active_icon || resolved.icon) : resolved.icon;

  el.style.setProperty('--key-bg', bg);
  el.style.setProperty('--key-fg', resolved.text_color || '#ffffff');
  el.classList.toggle('is-active', active);
  el.classList.toggle('icon-cover', Boolean(resolved.icon_fit === 'cover' && icon?.type === 'image' && icon?.value));

  let badge = '';
  if (btn.type === 'folder') {
    badge = '<span class="folder-badge"></span>';
  } else if (btn.type === 'toggle') {
    badge = '<span class="toggle-dot"></span>';
  }

  // Show live per-app volume % badge on app_volume buttons
  let volBadge = '';
  if (btn.action?.type === 'app_volume' && btn.action?.app && btn.action.app !== '__active__') {
    const sess = findAppSession(btn.action.app);
    if (sess) {
      volBadge = `<span class="vol-badge">${sess.muted ? 'MUTE' : `${sess.volume}%`}</span>`;
    }
  }

  el.innerHTML = `
    ${badge}
    ${volBadge}
    ${icon && icon.value ? `<div class="btn-icon-wrap">${renderIconHTML(icon)}</div>` : ''}
    ${label ? `<div class="btn-label">${escapeHtml(label)}</div>` : ''}
  `;
}

function updateDynamicVisuals() {
  const prof = getCurrentProfile();
  if (!prof) return;
  const inFolder = state.folderStack.length > 0;
  const buttonMaps = inFolder
    ? [state.folderStack[state.folderStack.length - 1].buttons || {}]
    : (prof.pages || []).map((p) => p.buttons || {});

  buttonMaps.forEach((btnMap) => {
    Object.values(btnMap).forEach((btn) => {
      if (!btn) return;
      const dynamic =
        btn.type === 'toggle' ||
        btn.type === 'widget' ||
        btn.type === 'timer' ||
        btn.action?.type === 'app_volume';
      if (dynamic) {
        const el = els.pagesTrack.querySelector(`[data-btn-id="${CSS.escape(btn.id)}"]`);
        if (el) applyButtonVisuals(el, btn);
      }
    });
  });

  const activeLayer = getActiveGlobalLayer();
  if (activeLayer && els.globalDockBar) {
    Object.values(activeLayer.buttons || {}).forEach((btn) => {
      if (!btn) return;
      const el = els.globalDockBar.querySelector(`[data-btn-id="${CSS.escape(btn.id)}"]`);
      if (el) applyButtonVisuals(el, btn);
    });
  }
}

function renderPageFooter() {
  const prof = getCurrentProfile();
  const pages = prof?.pages || [];
  const inFolder = state.folderStack.length > 0;

  if (inFolder || pages.length <= 1) {
    els.pageFooter.classList.add('hidden');
    return;
  }

  els.pageFooter.classList.remove('hidden');
  els.prevPageBtn.disabled = state.pageIndex <= 0;
  els.nextPageBtn.disabled = state.pageIndex >= pages.length - 1;

  els.pageDots.innerHTML = pages
    .map(
      (pg, idx) =>
        `<button class="page-dot ${idx === state.pageIndex ? 'active' : ''}" data-page="${idx}" aria-label="${escapeHtml(pg.name || `Page ${idx + 1}`)}"></button>`
    )
    .join('');
}

// ---------- Instant Touch & Action Triggering ----------

function attachKeyEvents(el, btn, isBack) {
  let downX = 0;
  let downY = 0;
  let cancelled = false;
  let longPressTimer = null;
  let longPressed = false;

  el.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
    cancelled = false;
    longPressed = false;
    el.classList.add('pressed');

    if (btn && btn.type === 'timer') {
      longPressTimer = setTimeout(() => {
        longPressed = true;
        el.classList.remove('pressed');
        triggerButton(btn, true);
        showToast('Timer reset');
      }, 650);
    }
  });

  el.addEventListener('pointermove', (e) => {
    if (state.isSwiping || Math.abs(e.clientX - downX) > 12 || Math.abs(e.clientY - downY) > 16) {
      cancelled = true;
      clearTimeout(longPressTimer);
      el.classList.remove('pressed');
    }
  });

  el.addEventListener('pointercancel', () => {
    cancelled = true;
    clearTimeout(longPressTimer);
    el.classList.remove('pressed');
  });

  el.addEventListener('pointerup', (e) => {
    clearTimeout(longPressTimer);
    el.classList.remove('pressed');
    if (cancelled || longPressed || state.isSwiping) return;
    e.preventDefault();

    if (isBack) {
      state.folderStack.pop();
      renderProfileSelect();
      renderGrid();
      renderPageFooter();
      return;
    }
    let stepDelta = 0;
    if (btn && btn.type === 'encoder') {
      const zone = e.target.closest('[data-step]');
      stepDelta = zone ? Number(zone.dataset.step) || 0 : 0;
    }
    triggerButton(btn, false, stepDelta);
  });
}

function triggerButton(btn, resetTimer = false, stepDelta = 0) {
  if (!btn) return;

  if (btn.type === 'folder') {
    state.folderStack.push(btn.folder || { name: btn.label || 'Folder', buttons: {} });
    renderProfileSelect();
    renderGrid();
    renderPageFooter();
    return;
  }

  if (btn.action?.type === 'profile' && btn.action.profile_id) {
    switchProfile(btn.action.profile_id, true);
    return;
  }

  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
    showToast('Not connected to Windows agent', true);
    return;
  }

  state.ws.send(
    JSON.stringify({
      type: 'trigger',
      req_id: ++state.reqCounter,
      profile_id: state.profileId,
      button_id: btn.id,
      reset_timer: resetTimer,
      step_delta: stepDelta,
    })
  );
}

function switchProfile(profileId, manual = true) {
  if (!getProfiles().some((p) => p.id === profileId)) return;
  state.profileId = profileId;
  state.pageIndex = 0;
  state.folderStack = [];
  if (manual && state.ws?.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'manual_profile_select', profile_id: profileId }));
  }
  renderAll();
}

// ---------- iOS-Style Interactive Page Swiping & Controls ----------

const swipe = {
  active: false,
  locked: false,
  horizontal: false,
  isMouse: false,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastTime: 0,
  velocityX: 0,
  dx: 0,
};

function canSwipePages() {
  const pages = getCurrentProfile()?.pages || [];
  return state.folderStack.length === 0 && pages.length > 1;
}

function clearPressedKeys() {
  els.pagesTrack.querySelectorAll('.deck-key.pressed').forEach((k) => k.classList.remove('pressed'));
}

function beginSwipe(x, y, isMouse = false) {
  if (!canSwipePages()) return;
  swipe.active = true;
  swipe.locked = false;
  swipe.horizontal = false;
  swipe.isMouse = isMouse;
  swipe.startX = x;
  swipe.startY = y;
  swipe.lastX = x;
  swipe.lastTime = performance.now();
  swipe.velocityX = 0;
  swipe.dx = 0;
}

function moveSwipe(x, y) {
  if (!swipe.active) return false;
  const dx = x - swipe.startX;
  const dy = y - swipe.startY;

  if (!swipe.locked) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return false;
    swipe.locked = true;
    swipe.horizontal = Math.abs(dx) > Math.abs(dy) * 1.05;
    if (!swipe.horizontal) {
      swipe.active = false;
      return false;
    }
    state.isSwiping = true;
    clearPressedKeys();
    els.pagesTrack.classList.remove('animating');
  }

  const now = performance.now();
  const dt = Math.max(1, now - swipe.lastTime);
  const instVel = (x - swipe.lastX) / dt;
  swipe.velocityX = swipe.velocityX * 0.35 + instVel * 0.65;
  swipe.lastX = x;
  swipe.lastTime = now;
  swipe.dx = dx;

  const pages = getCurrentProfile()?.pages || [];
  const pageW = els.pagesViewport.clientWidth || els.gridStage.clientWidth || window.innerWidth;
  const baseOffset = -state.pageIndex * pageW;

  let effectiveDx = dx;
  const atFirst = state.pageIndex === 0 && dx > 0;
  const atLast = state.pageIndex >= pages.length - 1 && dx < 0;
  if (atFirst || atLast) {
    // iOS rubber-band overscroll resistance
    const sign = Math.sign(dx);
    const abs = Math.abs(dx);
    effectiveDx = sign * ((abs * 0.32) / (1 + abs / Math.max(1, pageW * 0.9)));
  }

  setTrackOffset(baseOffset + effectiveDx, false);
  return true;
}

function endSwipe() {
  if (!swipe.active) return;
  const wasHorizontal = swipe.horizontal;
  const dx = swipe.dx;
  const vel = swipe.velocityX;
  swipe.active = false;
  swipe.locked = false;
  swipe.horizontal = false;

  if (!wasHorizontal) {
    state.isSwiping = false;
    return;
  }

  const pages = getCurrentProfile()?.pages || [];
  const pageW = els.pagesViewport.clientWidth || els.gridStage.clientWidth || window.innerWidth;
  const distThreshold = pageW * 0.22;
  const flickThreshold = 0.35; // px per ms

  let targetPage = state.pageIndex;
  if ((dx < -distThreshold || (vel < -flickThreshold && dx < -18)) && state.pageIndex < pages.length - 1) {
    targetPage = state.pageIndex + 1;
  } else if ((dx > distThreshold || (vel > flickThreshold && dx > 18)) && state.pageIndex > 0) {
    targetPage = state.pageIndex - 1;
  }

  goToPage(targetPage, true);
  // Keep isSwiping true briefly so the trailing pointerup on any key doesn't fire
  setTimeout(() => {
    state.isSwiping = false;
  }, 60);
}

// Touch swipe listeners (passive: false on touchmove to prevent iOS Safari scroll hijack)
els.pagesViewport.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length !== 1) return;
    beginSwipe(e.touches[0].clientX, e.touches[0].clientY, false);
  },
  { passive: true }
);

els.pagesViewport.addEventListener(
  'touchmove',
  (e) => {
    if (!swipe.active || swipe.isMouse || e.touches.length !== 1) return;
    const handled = moveSwipe(e.touches[0].clientX, e.touches[0].clientY);
    if (handled && e.cancelable) {
      e.preventDefault();
    }
  },
  { passive: false }
);

els.pagesViewport.addEventListener('touchend', () => {
  if (!swipe.isMouse) endSwipe();
}, { passive: true });

els.pagesViewport.addEventListener('touchcancel', () => {
  if (!swipe.isMouse) endSwipe();
}, { passive: true });

// Mouse/pen drag swipe support for desktop & 2-in-1 devices
els.pagesViewport.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.button !== 0) return;
  beginSwipe(e.clientX, e.clientY, true);
});

window.addEventListener('pointermove', (e) => {
  if (!swipe.active || !swipe.isMouse) return;
  moveSwipe(e.clientX, e.clientY);
});

window.addEventListener('pointerup', () => {
  if (swipe.active && swipe.isMouse) endSwipe();
});

window.addEventListener('pointercancel', () => {
  if (swipe.active && swipe.isMouse) endSwipe();
});

els.profileSelect.addEventListener('change', (e) => {
  switchProfile(e.target.value, true);
});

if (els.profileLockBtn) {
  els.profileLockBtn.addEventListener('click', () => {
    state.profileLocked = !state.profileLocked;
    els.profileLockBtn.textContent = state.profileLocked ? '🔒' : '🔓';
    els.profileLockBtn.classList.toggle('locked', state.profileLocked);
    els.profileLockBtn.title = state.profileLocked
      ? 'Profile locked (auto-switch paused) — tap to unlock'
      : 'Lock current profile (pause auto-switch)';
    showToast(state.profileLocked ? 'Profile locked' : 'Auto-switch unlocked');
  });
}

// Visibility-aware telemetry pausing: notify host when PWA/tab is hidden or visible
document.addEventListener('visibilitychange', () => {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'visibility', visible: !document.hidden }));
  }
});

els.prevPageBtn.addEventListener('click', () => {
  if (state.pageIndex > 0) {
    goToPage(state.pageIndex - 1, true);
  }
});

els.nextPageBtn.addEventListener('click', () => {
  const pages = getCurrentProfile()?.pages || [];
  if (state.pageIndex < pages.length - 1) {
    goToPage(state.pageIndex + 1, true);
  }
});

els.pageDots.addEventListener('click', (e) => {
  const dot = e.target.closest('.page-dot');
  if (!dot) return;
  goToPage(Number(dot.dataset.page) || 0, true);
});

els.fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else if (document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
});

let resizeRaf = 0;
function handleViewportResize() {
  if (!state.config) return;
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    const prof = getCurrentProfile();
    if (!prof) return;
    applyAdaptiveSizing(prof);
    if (state.folderStack.length === 0) {
      const pageW = els.pagesViewport.clientWidth || els.gridStage.clientWidth || window.innerWidth;
      setTrackOffset(-state.pageIndex * pageW, false);
    }
  });
}

window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 80));
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(handleViewportResize).observe(els.pagesViewport);
}

bootstrap();
