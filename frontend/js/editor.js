import { SVG_ICONS, EMOJI_PRESETS, COLOR_PRESETS, renderIconHTML, isSafeImageUrl, escapeHtml } from './icons.js?v=8';
import { PRESET_PROFILES } from './presets.js?v=13';

// Ensure the Desktop Editor is never intercepted by a stale PWA Service Worker
if ('serviceWorker' in navigator && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((r) => r.unregister());
  }).catch(() => {});
  if ('caches' in window) {
    caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
  }
}

const VALID_THEMES = ['liquid-glass', 'obsidian', 'frosted-light'];

function applyUiTheme(themeName) {
  const t = VALID_THEMES.includes(themeName) ? themeName : 'liquid-glass';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('glassdeck_ui_theme', t); } catch {}
  const switcher = document.getElementById('themeSwitcher');
  if (switcher) {
    switcher.querySelectorAll('[data-ui-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.uiTheme === t);
    });
  }
}

try {
  applyUiTheme(localStorage.getItem('glassdeck_ui_theme') || 'liquid-glass');
} catch {
  applyUiTheme('liquid-glass');
}

const state = {
  config: null,
  profileId: null,
  pageIndex: 0,
  folderStack: [], // array of { slot, folder }
  selectedSlot: null,
  portraitPreview: false,
  audioDevices: [],
  audioSessions: [],
  soundClips: [],
  soundDevices: [],
  obsState: { connected: false, scenes: [], inputs: [] },
  uploadedIcons: [],
  iconApps: [],
  iconAppsLoaded: false,
  appIconFilter: '',
  iconPickerTarget: 'normal', // 'normal' | 'active'
  iconTab: 'svg', // 'svg' | 'emoji' | 'apps' | 'image'
  recordingHotkey: false,
  recordingCallback: null,
  dragSourceSlot: null,
  clipboardButton: null,
  suppressClickUntil: 0,
};

const els = {
  clientCountPill: document.getElementById('clientCountPill'),
  themeSwitcher: document.getElementById('themeSwitcher'),
  autoSwitchToggle: document.getElementById('autoSwitchToggle'),
  pairModalBtn: document.getElementById('pairModalBtn'),
  obsModalBtn: document.getElementById('obsModalBtn'),
  updateModalBtn: document.getElementById('updateModalBtn'),
  updateModal: document.getElementById('updateModal'),
  closeUpdateModalBtn: document.getElementById('closeUpdateModalBtn'),
  updateStatusBanner: document.getElementById('updateStatusBanner'),
  updateDetailsBox: document.getElementById('updateDetailsBox'),
  recheckUpdateBtn: document.getElementById('recheckUpdateBtn'),
  pullUpdateBtn: document.getElementById('pullUpdateBtn'),
  viewGithubReleaseLink: document.getElementById('viewGithubReleaseLink'),
  obsModal: document.getElementById('obsModal'),
  closeObsModalBtn: document.getElementById('closeObsModalBtn'),
  obsStatusBanner: document.getElementById('obsStatusBanner'),
  obsEnabledInput: document.getElementById('obsEnabledInput'),
  obsHostInput: document.getElementById('obsHostInput'),
  obsPortInput: document.getElementById('obsPortInput'),
  obsPassInput: document.getElementById('obsPassInput'),
  saveObsBtn: document.getElementById('saveObsBtn'),
  importBtn: document.getElementById('importBtn'),
  importFileInput: document.getElementById('importFileInput'),
  exportBtn: document.getElementById('exportBtn'),
  saveBtn: document.getElementById('saveBtn'),
  profileList: document.getElementById('profileList'),
  presetModalBtn: document.getElementById('presetModalBtn'),
  presetModal: document.getElementById('presetModal'),
  closePresetModalBtn: document.getElementById('closePresetModalBtn'),
  presetGallery: document.getElementById('presetGallery'),
  addProfileBtn: document.getElementById('addProfileBtn'),
  profileNameInput: document.getElementById('profileNameInput'),
  tileCountBadge: document.getElementById('tileCountBadge'),
  gridPresets: document.getElementById('gridPresets'),
  colsInput: document.getElementById('colsInput'),
  rowsInput: document.getElementById('rowsInput'),
  colsDecBtn: document.getElementById('colsDecBtn'),
  colsIncBtn: document.getElementById('colsIncBtn'),
  rowsDecBtn: document.getElementById('rowsDecBtn'),
  rowsIncBtn: document.getElementById('rowsIncBtn'),
  gapRangeInput: document.getElementById('gapRangeInput'),
  gapValText: document.getElementById('gapValText'),
  radiusRangeInput: document.getElementById('radiusRangeInput'),
  radiusValText: document.getElementById('radiusValText'),
  deckBgColorInput: document.getElementById('deckBgColorInput'),
  deckBgColorHex: document.getElementById('deckBgColorHex'),
  showStatusBarToggle: document.getElementById('showStatusBarToggle'),
  autoSwitchInput: document.getElementById('autoSwitchInput'),
  openAppsSelect: document.getElementById('openAppsSelect'),
  refreshAppsBtn: document.getElementById('refreshAppsBtn'),
  deleteProfileBtn: document.getElementById('deleteProfileBtn'),
  pageList: document.getElementById('pageList'),
  addPageBtn: document.getElementById('addPageBtn'),
  editorBreadcrumb: document.getElementById('editorBreadcrumb'),
  orientationToggleBtn: document.getElementById('orientationToggleBtn'),
  openFolderBtn: document.getElementById('openFolderBtn'),
  ipadFrame: document.getElementById('ipadFrame'),
  previewGrid: document.getElementById('previewGrid'),
  inspectorTitle: document.getElementById('inspectorTitle'),
  inspectorBody: document.getElementById('inspectorBody'),
  testActionBtn: document.getElementById('testActionBtn'),
  clearSlotBtn: document.getElementById('clearSlotBtn'),
  pairModal: document.getElementById('pairModal'),
  closePairModalBtn: document.getElementById('closePairModalBtn'),
  qrImage: document.getElementById('qrImage'),
  pairPinText: document.getElementById('pairPinText'),
  pairUrlText: document.getElementById('pairUrlText'),
  regenPinBtn: document.getElementById('regenPinBtn'),
  revokeDevicesBtn: document.getElementById('revokeDevicesBtn'),
  contextMenu: document.getElementById('contextMenu'),
  toastContainer: document.getElementById('toastContainer'),
};

function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function showToast(msg, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = msg;
  els.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

// ---------- Data Helpers ----------

function getProfile() {
  return state.config.profiles.find((p) => p.id === state.profileId) || state.config.profiles[0];
}

function getActiveButtonsMap() {
  if (state.folderStack.length > 0) {
    const top = state.folderStack[state.folderStack.length - 1].folder;
    top.buttons = top.buttons || {};
    return top.buttons;
  }
  const prof = getProfile();
  const page = prof.pages[state.pageIndex] || prof.pages[0];
  page.buttons = page.buttons || {};
  return page.buttons;
}

function getSelectedButton() {
  if (state.selectedSlot === null) return null;
  return getActiveButtonsMap()[String(state.selectedSlot)] || null;
}

function createEmptyButton() {
  return {
    id: uid('btn'),
    label: 'New Button',
    icon: { type: 'svg', value: 'zap' },
    color: '#1e293b',
    text_color: '#ffffff',
    type: 'action',
    action: { type: 'hotkey', keys: [], hold_ms: 45 },
  };
}

function deepCloneButton(btn) {
  const copy = JSON.parse(JSON.stringify(btn));
  const assignFreshIds = (b) => {
    if (!b || typeof b !== 'object') return;
    b.id = uid('btn');
    if (b.folder && b.folder.buttons && typeof b.folder.buttons === 'object') {
      Object.values(b.folder.buttons).forEach(assignFreshIds);
    }
  };
  assignFreshIds(copy);
  return copy;
}

function deepClonePage(page, newName) {
  const copy = JSON.parse(JSON.stringify(page));
  copy.id = uid('page');
  copy.name = newName || `${page.name || 'Page'} (Copy)`;
  const nextButtons = {};
  Object.entries(copy.buttons || {}).forEach(([slot, btn]) => {
    if (btn) nextButtons[slot] = deepCloneButton(btn);
  });
  copy.buttons = nextButtons;
  return copy;
}

function deepCloneProfile(prof, newName) {
  const copy = JSON.parse(JSON.stringify(prof));
  copy.id = uid('prof');
  copy.name = newName || `${prof.name || 'Profile'} (Copy)`;
  copy.pages = (copy.pages || []).map((pg) => deepClonePage(pg, pg.name));
  return copy;
}

// ---------- API Calls ----------

async function loadInitialData() {
  try {
    const cfgRes = await fetch('/api/config');
    if (!cfgRes.ok) throw new Error('Backend not ready');
    state.config = await cfgRes.json();
    state.profileId = state.config.profiles?.[0]?.id || null;
    state.pageIndex = 0;

    // Render grid immediately so tiles never stay blank even if secondary endpoints are slow
    els.autoSwitchToggle.checked = state.config.settings?.auto_switch_enabled !== false;
    if (state.config.settings?.ui_theme) {
      applyUiTheme(state.config.settings.ui_theme);
    }
    renderAll();

    const safeJson = async (url) => {
      try {
        const r = await fetch(url);
        return r.ok ? await r.json() : {};
      } catch {
        return {};
      }
    };

    const [info, audioData, sessData, soundsData, obsData, uploadsData] = await Promise.all([
      safeJson('/api/info'),
      safeJson('/api/system/audio-devices'),
      safeJson('/api/system/audio-sessions'),
      safeJson('/api/soundboard/clips'),
      safeJson('/api/obs/state'),
      safeJson('/api/icons/uploads'),
    ]);

    state.audioDevices = audioData.devices || [];
    state.audioSessions = sessData.sessions || [];
    state.soundClips = soundsData.clips || [];
    state.soundDevices = soundsData.devices || [];
    state.obsState = obsData.obs || state.obsState;
    state.uploadedIcons = uploadsData.icons || [];

    els.clientCountPill.textContent = `${info.connected_clients || 0} device${info.connected_clients === 1 ? '' : 's'} connected`;

    refreshRunningApps();
    renderInspector();
    setInterval(pollClientCount, 4000);
  } catch {
    setTimeout(loadInitialData, 1000);
  }
}

async function pollClientCount() {
  try {
    const resp = await fetch('/api/info');
    const info = await resp.json();
    const n = info.connected_clients || 0;
    els.clientCountPill.textContent = `${n} device${n === 1 ? '' : 's'} connected`;
  } catch {}
}

async function refreshRunningApps() {
  try {
    const resp = await fetch('/api/system/windows');
    const data = await resp.json();
    const procs = data.processes || [];
    els.openAppsSelect.innerHTML =
      '<option value="">Pick running Windows app…</option>' +
      procs.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  } catch {}
}

async function saveConfig(silent = false) {
  try {
    const resp = await fetch('/api/config', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-GlassDeck-Request': '1',
      },
      body: JSON.stringify(state.config),
    });
    if (!resp.ok) throw new Error('Save failed');
    if (!silent) showToast('Saved & synced to devices');
  } catch (err) {
    showToast(err.message || 'Failed to save config', true);
  }
}

// ---------- Rendering ----------

function renderAll() {
  renderSidebar();
  renderPreview();
  renderInspector();
}

function renderSidebar() {
  const prof = getProfile();
  if (!prof) return;

  const defProfId = state.config.settings?.default_profile_id;
  els.profileList.innerHTML = state.config.profiles
    .map(
      (p) => `
      <div class="list-item ${p.id === prof.id ? 'active' : ''}" data-profile-id="${escapeHtml(p.id)}" title="Right-click for options · Double-click to rename">
        <span class="item-label">${escapeHtml(p.name)}${p.id === defProfId ? ' ★' : ''}</span>
        <small>${p.cols}×${p.rows}</small>
      </div>`
    )
    .join('');

  els.profileNameInput.value = prof.name || '';
  const cols = Math.max(1, Number(prof.cols) || 5);
  const rows = Math.max(1, Number(prof.rows) || 3);
  els.colsInput.value = cols;
  els.rowsInput.value = rows;
  els.tileCountBadge.textContent = `${cols * rows} tile${cols * rows === 1 ? '' : 's'}`;
  els.autoSwitchInput.value = (prof.auto_switch_apps || []).join(', ');
  els.deleteProfileBtn.disabled = state.config.profiles.length <= 1;

  const settings = state.config.settings || {};
  const gapPx = settings.button_gap_px ?? 12;
  const radiusPx = settings.button_radius_px ?? 18;
  const bgColor = settings.bg_color || '#09090b';
  els.gapRangeInput.value = gapPx;
  els.gapValText.textContent = `${gapPx}px`;
  els.radiusRangeInput.value = radiusPx;
  els.radiusValText.textContent = `${radiusPx}px`;
  els.deckBgColorInput.value = /^#[0-9a-fA-F]{6}$/.test(bgColor) ? bgColor : '#09090b';
  els.deckBgColorHex.value = bgColor;
  els.showStatusBarToggle.checked = settings.show_status_bar !== false;

  els.gridPresets.querySelectorAll('.chip').forEach((chip) => {
    const match = Number(chip.dataset.cols) === prof.cols && Number(chip.dataset.rows) === prof.rows;
    chip.classList.toggle('active', match);
  });

  els.pageList.innerHTML = (prof.pages || [])
    .map(
      (pg, idx) => `
      <div class="list-item ${idx === state.pageIndex && state.folderStack.length === 0 ? 'active' : ''}" data-page-idx="${idx}" title="Right-click for options · Double-click to rename">
        <span class="item-label">${escapeHtml(pg.name || `Page ${idx + 1}`)}</span>
        ${prof.pages.length > 1 ? `<button class="btn sm danger" data-del-page="${idx}" style="padding:2px 6px;">✕</button>` : ''}
      </div>`
    )
    .join('');
}

function renderPreview() {
  const prof = getProfile();
  if (!prof) return;

  // Breadcrumb
  const pageName = prof.pages[state.pageIndex]?.name || `Page ${state.pageIndex + 1}`;
  let crumbHtml = `<button class="crumb-btn" data-crumb="-1">${escapeHtml(prof.name)} / ${escapeHtml(pageName)}</button>`;
  state.folderStack.forEach((entry, i) => {
    crumbHtml += ` <span>/</span> <button class="crumb-btn" data-crumb="${i}">${escapeHtml(entry.folder.name || 'Folder')}</button>`;
  });
  els.editorBreadcrumb.innerHTML = crumbHtml;

  // Frame orientation & deck appearance
  const settings = state.config.settings || {};
  const customBg = settings.bg_color && settings.bg_color !== '#09090b' ? settings.bg_color : '';
  if (customBg) {
    els.ipadFrame.style.setProperty('--deck-bg', customBg);
  } else {
    els.ipadFrame.style.removeProperty('--deck-bg');
  }
  els.ipadFrame.style.setProperty('--btn-gap', `${settings.button_gap_px ?? 12}px`);
  els.ipadFrame.style.setProperty('--btn-radius', `${settings.button_radius_px ?? 18}px`);

  els.ipadFrame.classList.toggle('portrait', state.portraitPreview);
  els.orientationToggleBtn.textContent = state.portraitPreview ? 'Portrait' : 'Landscape';

  let cols = Math.max(1, Number(prof.cols) || 5);
  let rows = Math.max(1, Number(prof.rows) || 3);
  if (state.portraitPreview && cols > rows) {
    [cols, rows] = [rows, cols];
  }
  const isDense = cols > 9 || rows > 6;
  els.ipadFrame.classList.toggle('scrollable', isDense);
  els.previewGrid.classList.toggle('dense-scroll', isDense);
  els.previewGrid.style.setProperty('--cols', String(cols));
  els.previewGrid.style.setProperty('--rows', String(rows));

  const totalSlots = Math.max(1, (Number(prof.cols) || 5) * (Number(prof.rows) || 3));
  const inFolder = state.folderStack.length > 0;
  const isRearranging = Boolean(tileDrag.active && tileDrag.workingMap);
  const buttons = isRearranging ? tileDrag.workingMap : getActiveButtonsMap();

  els.previewGrid.classList.toggle('rearranging', isRearranging);

  const frag = document.createDocumentFragment();
  for (let i = 0; i < totalSlots; i++) {
    if (inFolder && i === 0) {
      const back = document.createElement('div');
      back.className = 'deck-key';
      back.style.setProperty('--key-bg', '#27272a');
      back.style.setProperty('--key-fg', '#a1a1aa');
      back.innerHTML = `
        <div class="btn-icon-wrap">${renderIconHTML({ type: 'svg', value: 'arrow-left' })}</div>
        <div class="btn-label">Back (Auto)</div>
      `;
      back.addEventListener('click', () => {
        state.folderStack.pop();
        state.selectedSlot = null;
        renderAll();
      });
      frag.appendChild(back);
      continue;
    }

    if (isRearranging && i === tileDrag.placeholderSlot) {
      const ph = document.createElement('div');
      ph.className = 'deck-key drag-placeholder';
      ph.dataset.slot = String(i);
      frag.appendChild(ph);
      continue;
    }

    const btn = buttons[String(i)];
    const el = document.createElement('div');
    el.className = `deck-key ${btn ? '' : 'empty'} ${!isRearranging && state.selectedSlot === i ? 'selected' : ''}`;
    el.dataset.slot = String(i);
    if (btn) el.dataset.btnId = btn.id;

    if (btn) {
      el.style.setProperty('--key-bg', btn.color || '#18181b');
      el.style.setProperty('--key-fg', btn.text_color || '#ffffff');
      const colSpan = Math.max(1, Math.min(cols, Number(btn.col_span) || 1));
      const rowSpan = Math.max(1, Math.min(rows, Number(btn.row_span) || 1));
      if (colSpan > 1) el.style.gridColumn = `span ${colSpan}`;
      if (rowSpan > 1) el.style.gridRow = `span ${rowSpan}`;
      if (btn.icon_fit === 'cover' && btn.icon?.type === 'image' && btn.icon?.value) {
        el.classList.add('icon-cover');
      }
      const badge = btn.type === 'folder' ? '<span class="folder-badge"></span>' : btn.type === 'toggle' ? '<span class="toggle-dot"></span>' : '';
      el.innerHTML = `
        ${badge}
        ${btn.icon?.value ? `<div class="btn-icon-wrap">${renderIconHTML(btn.icon)}</div>` : ''}
        ${btn.label ? `<div class="btn-label">${escapeHtml(btn.label)}</div>` : ''}
      `;
    }

    el.addEventListener('click', () => {
      if (performance.now() < state.suppressClickUntil) return;
      if (!buttons[String(i)]) {
        buttons[String(i)] = createEmptyButton();
      }
      state.selectedSlot = i;
      state.iconPickerTarget = 'normal';
      renderPreview();
      renderInspector();
    });

    el.addEventListener('dblclick', () => {
      const b = buttons[String(i)];
      if (b && b.type === 'folder') {
        openSelectedFolder(i, b);
      }
    });

    // Pointer-based Drag & Drop (works reliably in Tauri WebView2 & all browsers)
    if (btn) {
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        startTilePointerTrack(e, i, el);
      });
    }

    frag.appendChild(el);
  }

  els.previewGrid.innerHTML = '';
  els.previewGrid.appendChild(frag);

  const sel = getSelectedButton();
  els.openFolderBtn.style.display = sel && sel.type === 'folder' ? 'inline-flex' : 'none';
}

function openSelectedFolder(slot, btn) {
  btn.folder = btn.folder || { name: btn.label || 'Folder', buttons: {} };
  state.folderStack.push({ slot, folder: btn.folder });
  state.selectedSlot = null;
  renderAll();
}

// ---------- Inspector ----------

function renderInspector() {
  stopHotkeyRecording();
  const btn = getSelectedButton();
  els.testActionBtn.disabled = !btn || btn.type === 'folder';
  els.clearSlotBtn.disabled = !btn;

  if (!btn) {
    els.inspectorTitle.textContent = 'Select a Slot';
    els.inspectorBody.innerHTML = `
      <p style="color: var(--text-muted); font-size: 13px;">
        Click any slot on the device preview to create or edit a button.
      </p>`;
    return;
  }

  els.inspectorTitle.textContent = `Slot #${state.selectedSlot + 1}`;
  const isToggle = btn.type === 'toggle';
  const isFolder = btn.type === 'folder';
  const isWidget = btn.type === 'widget';
  const isTimer = btn.type === 'timer';

  els.inspectorBody.innerHTML = `
    <div class="field">
      <label>Button Mode</label>
      <select id="btnModeSelect">
        <option value="action" ${btn.type === 'action' ? 'selected' : ''}>Standard Action</option>
        <option value="toggle" ${isToggle ? 'selected' : ''}>Toggle (2-State)</option>
        <option value="widget" ${isWidget ? 'selected' : ''}>Live Monitor / Now Playing Tile</option>
        <option value="timer" ${isTimer ? 'selected' : ''}>Countdown / Pomodoro Timer</option>
        <option value="folder" ${isFolder ? 'selected' : ''}>Folder (Nested Grid)</option>
      </select>
    </div>

    <div class="row">
      <div class="field">
        <label>${isToggle ? 'Inactive Label' : 'Label'}</label>
        <input type="text" id="btnLabelInput" value="${escapeHtml(btn.label || '')}" />
      </div>
      ${
        isToggle
          ? `<div class="field">
              <label>Active Label</label>
              <input type="text" id="btnActiveLabelInput" value="${escapeHtml(btn.active_label || '')}" />
            </div>`
          : ''
      }
    </div>

    <div class="field">
      <label>${isToggle ? 'Inactive Background Color' : 'Background Color'}</label>
      <div class="color-swatches" id="normalSwatches">
        ${COLOR_PRESETS.map((c) => `<button class="swatch ${btn.color === c ? 'active' : ''}" data-color="${c}" style="background:${c};"></button>`).join('')}
      </div>
      <div class="row" style="margin-top:4px;">
        <input type="color" id="btnColorPicker" value="${escapeHtml(btn.color || '#1e293b')}" style="padding:2px;height:32px;flex:0 0 56px;" />
        <input type="text" id="btnColorHex" value="${escapeHtml(btn.color || '#1e293b')}" />
      </div>
    </div>

    <div class="row">
      <div class="field">
        <label>Text Color</label>
        <div class="row">
          <input type="color" id="btnTextColorPicker" value="${escapeHtml(btn.text_color || '#ffffff')}" style="padding:2px;height:30px;flex:0 0 46px;" />
          <input type="text" id="btnTextColorHex" value="${escapeHtml(btn.text_color || '#ffffff')}" />
        </div>
      </div>
      <div class="field">
        <label>Tile Size (W × H)</label>
        <div class="row">
          <input type="number" id="btnColSpanInput" min="1" value="${Number(btn.col_span) || 1}" title="Column span" />
          <input type="number" id="btnRowSpanInput" min="1" value="${Number(btn.row_span) || 1}" title="Row span" />
        </div>
      </div>
    </div>

    <div class="preset-chips" id="tileSpanPresets">
      <button class="chip ${(Number(btn.col_span) || 1) === 1 && (Number(btn.row_span) || 1) === 1 ? 'active' : ''}" data-cspan="1" data-rspan="1">1×1</button>
      <button class="chip ${(Number(btn.col_span) || 1) === 2 && (Number(btn.row_span) || 1) === 1 ? 'active' : ''}" data-cspan="2" data-rspan="1">2×1 Wide</button>
      <button class="chip ${(Number(btn.col_span) || 1) === 1 && (Number(btn.row_span) || 1) === 2 ? 'active' : ''}" data-cspan="1" data-rspan="2">1×2 Tall</button>
      <button class="chip ${(Number(btn.col_span) || 1) === 2 && (Number(btn.row_span) || 1) === 2 ? 'active' : ''}" data-cspan="2" data-rspan="2">2×2 Large</button>
    </div>

    ${
      isToggle
        ? `<div class="field">
            <label>Active Background Color</label>
            <div class="row">
              <input type="color" id="btnActiveColorPicker" value="${escapeHtml(btn.active_color || '#dc2626')}" style="padding:2px;height:32px;flex:0 0 56px;" />
              <input type="text" id="btnActiveColorHex" value="${escapeHtml(btn.active_color || '#dc2626')}" />
            </div>
          </div>`
        : ''
    }

    <div class="field">
      <div class="row" style="justify-content:space-between;">
        <label style="flex:0 0 auto;">Icon</label>
        ${
          isToggle
            ? `<div class="tabs" style="flex:0 0 auto; width: 170px;">
                <button class="tab-btn ${state.iconPickerTarget === 'normal' ? 'active' : ''}" data-icon-target="normal">Inactive</button>
                <button class="tab-btn ${state.iconPickerTarget === 'active' ? 'active' : ''}" data-icon-target="active">Active</button>
              </div>`
            : ''
        }
      </div>
      <div class="tabs" id="iconTabs">
        <button class="tab-btn ${state.iconTab === 'svg' ? 'active' : ''}" data-tab="svg">Icons</button>
        <button class="tab-btn ${state.iconTab === 'emoji' ? 'active' : ''}" data-tab="emoji">Emoji</button>
        <button class="tab-btn ${state.iconTab === 'apps' ? 'active' : ''}" data-tab="apps">App Icons</button>
        <button class="tab-btn ${state.iconTab === 'image' ? 'active' : ''}" data-tab="image">Upload</button>
      </div>
      <div id="iconPickerContainer"></div>
      <div class="row" style="margin-top:4px;">
        <label class="checkbox-row" style="font-size:12px;">
          <input type="checkbox" id="btnIconCoverInput" ${btn.icon_fit === 'cover' ? 'checked' : ''} />
          <span>Fill full tile (custom images)</span>
        </label>
        <button class="btn sm" id="clearIconBtn" type="button" style="flex:0 0 auto;">No Icon</button>
      </div>
    </div>

    <div class="divider"></div>
    <div id="actionSection" class="panel-section"></div>
  `;

  bindInspectorBaseEvents(btn);
  renderIconPicker(btn);
  renderActionSection(btn);
}

function bindInspectorBaseEvents(btn) {
  document.getElementById('btnModeSelect').addEventListener('change', (e) => {
    btn.type = e.target.value;
    if (btn.type === 'folder') {
      btn.folder = btn.folder || { name: btn.label || 'Folder', buttons: {} };
    } else if (btn.type === 'widget') {
      btn.widget_kind = btn.widget_kind || 'cpu';
    } else if (btn.type === 'timer') {
      btn.duration_sec = btn.duration_sec || 1500;
    } else if (btn.type === 'toggle') {
      btn.state_binding = btn.state_binding || 'custom';
      btn.active_color = btn.active_color || '#dc2626';
      btn.active_label = btn.active_label || btn.label;
      btn.active_icon = btn.active_icon || { ...(btn.icon || { type: 'svg', value: 'zap' }) };
      btn.action = btn.action || { type: 'hotkey', keys: [], hold_ms: 45 };
    } else {
      btn.action = btn.action || { type: 'hotkey', keys: [], hold_ms: 45 };
    }
    renderPreview();
    renderInspector();
  });

  document.getElementById('btnLabelInput').addEventListener('input', (e) => {
    btn.label = e.target.value;
    if (btn.type === 'folder' && btn.folder) btn.folder.name = btn.label;
    renderPreview();
  });

  const activeLabelInput = document.getElementById('btnActiveLabelInput');
  if (activeLabelInput) {
    activeLabelInput.addEventListener('input', (e) => {
      btn.active_label = e.target.value;
    });
  }

  document.getElementById('normalSwatches').addEventListener('click', (e) => {
    const sw = e.target.closest('.swatch');
    if (!sw) return;
    btn.color = sw.dataset.color;
    document.getElementById('btnColorPicker').value = btn.color;
    document.getElementById('btnColorHex').value = btn.color;
    renderPreview();
    renderInspector();
  });

  document.getElementById('btnColorPicker').addEventListener('input', (e) => {
    btn.color = e.target.value;
    document.getElementById('btnColorHex').value = btn.color;
    renderPreview();
  });

  document.getElementById('btnColorHex').addEventListener('change', (e) => {
    btn.color = e.target.value.trim() || '#1e293b';
    renderPreview();
  });

  document.getElementById('btnTextColorPicker').addEventListener('input', (e) => {
    btn.text_color = e.target.value;
    document.getElementById('btnTextColorHex').value = btn.text_color;
    renderPreview();
  });

  document.getElementById('btnTextColorHex').addEventListener('change', (e) => {
    btn.text_color = e.target.value.trim() || '#ffffff';
    renderPreview();
  });

  document.getElementById('btnColSpanInput').addEventListener('change', (e) => {
    btn.col_span = Math.max(1, Number(e.target.value) || 1);
    renderPreview();
    renderInspector();
  });

  document.getElementById('btnRowSpanInput').addEventListener('change', (e) => {
    btn.row_span = Math.max(1, Number(e.target.value) || 1);
    renderPreview();
    renderInspector();
  });

  document.getElementById('tileSpanPresets').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    btn.col_span = Math.max(1, Number(chip.dataset.cspan) || 1);
    btn.row_span = Math.max(1, Number(chip.dataset.rspan) || 1);
    renderPreview();
    renderInspector();
  });

  document.getElementById('btnIconCoverInput').addEventListener('change', (e) => {
    btn.icon_fit = e.target.checked ? 'cover' : 'contain';
    renderPreview();
  });

  document.getElementById('clearIconBtn').addEventListener('click', () => {
    if (state.iconPickerTarget === 'active') {
      btn.active_icon = { type: 'svg', value: '' };
    } else {
      btn.icon = { type: 'svg', value: '' };
    }
    renderPreview();
    renderIconPicker(btn);
  });

  const actPicker = document.getElementById('btnActiveColorPicker');
  const actHex = document.getElementById('btnActiveColorHex');
  if (actPicker && actHex) {
    actPicker.addEventListener('input', (e) => {
      btn.active_color = e.target.value;
      actHex.value = btn.active_color;
    });
    actHex.addEventListener('change', (e) => {
      btn.active_color = e.target.value.trim() || '#dc2626';
    });
  }

  els.inspectorBody.querySelectorAll('[data-icon-target]').forEach((b) => {
    b.addEventListener('click', () => {
      state.iconPickerTarget = b.dataset.iconTarget;
      renderInspector();
    });
  });

  document.getElementById('iconTabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    state.iconTab = tab.dataset.tab;
    renderInspector();
  });
}

function renderIconPicker(btn) {
  const container = document.getElementById('iconPickerContainer');
  const targetIcon = state.iconPickerTarget === 'active' ? btn.active_icon : btn.icon;
  const setTargetIcon = (iconObj) => {
    if (state.iconPickerTarget === 'active') {
      btn.active_icon = iconObj;
    } else {
      btn.icon = iconObj;
    }
    renderPreview();
    renderIconPicker(btn);
  };

  if (state.iconTab === 'svg') {
    container.innerHTML = `
      <div class="icon-grid">
        ${Object.keys(SVG_ICONS)
          .map((name) => {
            const active = targetIcon?.type === 'svg' && targetIcon?.value === name;
            return `<button class="icon-choice ${active ? 'active' : ''}" data-svg="${name}" title="${name}">${renderIconHTML({ type: 'svg', value: name })}</button>`;
          })
          .join('')}
      </div>`;
    container.querySelectorAll('[data-svg]').forEach((el) => {
      el.addEventListener('click', () => setTargetIcon({ type: 'svg', value: el.dataset.svg }));
    });
  } else if (state.iconTab === 'emoji') {
    container.innerHTML = `
      <div class="row" style="margin-bottom:6px;">
        <input type="text" id="customEmojiInput" placeholder="Type any emoji…" value="${targetIcon?.type === 'emoji' ? escapeHtml(targetIcon.value) : ''}" />
        <button class="btn sm" id="applyEmojiBtn" style="flex:0 0 auto;">Apply</button>
      </div>
      <div class="icon-grid">
        ${EMOJI_PRESETS.map((em) => `<button class="icon-choice ${targetIcon?.type === 'emoji' && targetIcon?.value === em ? 'active' : ''}" data-emoji="${em}" style="font-size:20px;">${em}</button>`).join('')}
      </div>`;
    container.querySelectorAll('[data-emoji]').forEach((el) => {
      el.addEventListener('click', () => setTargetIcon({ type: 'emoji', value: el.dataset.emoji }));
    });
    document.getElementById('applyEmojiBtn').addEventListener('click', () => {
      const val = document.getElementById('customEmojiInput').value.trim();
      if (val) setTargetIcon({ type: 'emoji', value: val });
    });
  } else if (state.iconTab === 'apps') {
    const renderAppsList = () => {
      const q = (state.appIconFilter || '').trim().toLowerCase();
      const filtered = state.iconApps.filter(
        (a) => !q || a.name.toLowerCase().includes(q) || a.process.toLowerCase().includes(q)
      );
      const listEl = document.getElementById('appIconList');
      if (!listEl) return;
      if (!state.iconAppsLoaded) {
        listEl.innerHTML = '<span style="font-size:12px;color:var(--text-muted);padding:8px;">Loading Windows apps…</span>';
        return;
      }
      if (!filtered.length) {
        listEl.innerHTML = '<span style="font-size:12px;color:var(--text-muted);padding:8px;">No matching apps found. Paste any .exe/.lnk path above.</span>';
        return;
      }
      listEl.innerHTML = filtered
        .slice(0, 60)
        .map(
          (a) => `
          <button type="button" class="app-icon-row" data-app-path="${escapeHtml(a.path)}" title="${escapeHtml(a.path)}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(a.name)}</span>
            <span class="app-badge ${a.source === 'installed' ? 'installed' : ''}">${a.source === 'running' ? 'Running' : 'App'}</span>
          </button>`
        )
        .join('');
      listEl.querySelectorAll('[data-app-path]').forEach((row) => {
        row.addEventListener('click', () => extractAppIcon(row.dataset.appPath));
      });
    };

    const extractAppIcon = async (targetPath) => {
      if (!targetPath) return;
      try {
        showToast('Extracting app icon…');
        const resp = await fetch('/api/icons/extract-app', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-GlassDeck-Request': '1',
          },
          body: JSON.stringify({ path: targetPath }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || 'Extraction failed');
        if (!state.uploadedIcons.some((u) => u.url === data.url)) {
          state.uploadedIcons.unshift({ filename: data.filename, url: data.url });
        }
        setTargetIcon({ type: 'image', value: data.url });
        showToast('App icon applied');
      } catch (err) {
        showToast(err.message || 'Could not extract icon', true);
      }
    };

    container.innerHTML = `
      <div class="row" style="margin-bottom:6px;">
        <input type="text" id="appIconSearchInput" placeholder="Search Windows apps…" value="${escapeHtml(state.appIconFilter)}" />
        <button class="btn sm" id="refreshIconAppsBtn" type="button" style="flex:0 0 auto;" title="Refresh Windows apps">↻</button>
      </div>
      <div class="app-icon-list" id="appIconList"></div>
      <div class="row" style="margin-top:6px;">
        <input type="text" id="customExeIconInput" placeholder="Or paste .exe / .lnk / .ico path…" />
        <button class="btn sm" id="extractExeIconBtn" type="button" style="flex:0 0 auto;">Extract</button>
      </div>
    `;

    document.getElementById('appIconSearchInput').addEventListener('input', (e) => {
      state.appIconFilter = e.target.value;
      renderAppsList();
    });

    document.getElementById('extractExeIconBtn').addEventListener('click', () => {
      const p = document.getElementById('customExeIconInput').value.trim();
      if (p) extractAppIcon(p);
    });

    const loadApps = async (force = false) => {
      if (state.iconAppsLoaded && !force) {
        renderAppsList();
        return;
      }
      state.iconAppsLoaded = false;
      renderAppsList();
      try {
        const resp = await fetch('/api/icons/apps');
        const data = await resp.json();
        state.iconApps = data.apps || [];
      } catch {
        state.iconApps = [];
      }
      state.iconAppsLoaded = true;
      renderAppsList();
    };

    document.getElementById('refreshIconAppsBtn').addEventListener('click', () => loadApps(true));
    loadApps(false);
  } else {
    container.innerHTML = `
      <div class="row" style="margin-bottom:6px;">
        <input type="file" id="iconUploadInput" accept=".png,.jpg,.jpeg,.gif,.svg,.webp,.ico" />
      </div>
      <div class="row" style="margin-bottom:6px;">
        <input type="text" id="customIconUrlInput" placeholder="Or paste image URL (https://…)" value="${targetIcon?.type === 'image' && /^https?:\/\//i.test(targetIcon.value || '') ? escapeHtml(targetIcon.value) : ''}" />
        <button class="btn sm" id="applyIconUrlBtn" type="button" style="flex:0 0 auto;">Use URL</button>
      </div>
      <div class="icon-grid">
        ${
          state.uploadedIcons.length
            ? state.uploadedIcons
                .map(
                  (u) => `
                  <div class="icon-choice-wrap">
                    <button class="icon-choice ${targetIcon?.type === 'image' && targetIcon?.value === u.url ? 'active' : ''}" data-img="${escapeHtml(u.url)}" title="${escapeHtml(u.filename)}" style="width:100%;"><img src="${escapeHtml(u.url)}" /></button>
                    <button class="icon-del-btn" data-del-icon="${escapeHtml(u.filename)}" title="Delete uploaded icon" type="button">×</button>
                  </div>`
                )
                .join('')
            : '<span style="grid-column:1/-1;font-size:12px;color:var(--text-muted);padding:6px;">Upload a PNG, SVG, GIF, ICO, or WebP icon above.</span>'
        }
      </div>`;
    container.querySelectorAll('[data-img]').forEach((el) => {
      el.addEventListener('click', () => setTargetIcon({ type: 'image', value: el.dataset.img }));
    });
    container.querySelectorAll('[data-del-icon]').forEach((delBtn) => {
      delBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const fname = delBtn.dataset.delIcon;
        try {
          await fetch(`/api/icons/uploads/${encodeURIComponent(fname)}`, {
            method: 'DELETE',
            headers: { 'X-GlassDeck-Request': '1' },
          });
          state.uploadedIcons = state.uploadedIcons.filter((u) => u.filename !== fname);
          renderIconPicker(btn);
          showToast('Deleted icon');
        } catch {
          showToast('Failed to delete icon', true);
        }
      });
    });
    document.getElementById('applyIconUrlBtn').addEventListener('click', () => {
      const url = document.getElementById('customIconUrlInput').value.trim();
      if (!url) return;
      if (!isSafeImageUrl(url)) {
        showToast('URL must start with https://, http://, or /uploads/', true);
        return;
      }
      setTargetIcon({ type: 'image', value: url });
    });
    document.getElementById('iconUploadInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('file', file);
      try {
        const resp = await fetch('/api/icons/upload', {
          method: 'POST',
          headers: { 'X-GlassDeck-Request': '1' },
          body: fd,
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || 'Upload failed');
        state.uploadedIcons.unshift({ filename: data.filename, url: data.url });
        setTargetIcon({ type: 'image', value: data.url });
        showToast('Icon uploaded');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
}

// ---------- Action Form Builder ----------

function renderActionSection(btn) {
  const sec = document.getElementById('actionSection');
  if (btn.type === 'folder') {
    sec.innerHTML = `
      <p style="font-size:13px;color:var(--text-muted);margin:0;">
        Folders open a nested grid with an automatic <strong>Back</strong> button in the top-left slot.
      </p>
      <button class="btn primary" id="openFolderInlineBtn">Open Folder Contents ▸</button>
    `;
    document.getElementById('openFolderInlineBtn').addEventListener('click', () => {
      openSelectedFolder(state.selectedSlot, btn);
    });
    return;
  }

  if (btn.type === 'widget') {
    btn.widget_kind = btn.widget_kind || 'cpu';
    sec.innerHTML = `
      <div class="field">
        <label>Live Tile Type</label>
        <select id="widgetKindSelect">
          <option value="cpu" ${btn.widget_kind === 'cpu' ? 'selected' : ''}>CPU Usage (%)</option>
          <option value="ram" ${btn.widget_kind === 'ram' ? 'selected' : ''}>RAM Usage (% &amp; GB)</option>
          <option value="gpu" ${btn.widget_kind === 'gpu' ? 'selected' : ''}>NVIDIA GPU Load &amp; Temp</option>
          <option value="net" ${btn.widget_kind === 'net' ? 'selected' : ''}>Network Down / Up Speed</option>
          <option value="now_playing" ${btn.widget_kind === 'now_playing' ? 'selected' : ''}>Windows Now Playing (Tap = Play/Pause)</option>
          <option value="clock" ${btn.widget_kind === 'clock' ? 'selected' : ''}>Digital Clock &amp; Date</option>
        </select>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin:0;">
        Updates automatically in real time on your device.
      </p>
    `;
    document.getElementById('widgetKindSelect').addEventListener('change', (e) => {
      btn.widget_kind = e.target.value;
    });
    return;
  }

  if (btn.type === 'timer') {
    btn.duration_sec = Number(btn.duration_sec || 1500);
    const mins = Math.floor(btn.duration_sec / 60);
    const secs = btn.duration_sec % 60;
    sec.innerHTML = `
      <div class="row">
        <div class="field">
          <label>Minutes</label>
          <input type="number" id="timerMinsInput" min="0" max="600" value="${mins}" />
        </div>
        <div class="field">
          <label>Seconds</label>
          <input type="number" id="timerSecsInput" min="0" max="59" value="${secs}" />
        </div>
      </div>
      <div class="preset-chips">
        <button class="chip" data-tdur="300">5m</button>
        <button class="chip" data-tdur="600">10m</button>
        <button class="chip" data-tdur="900">15m</button>
        <button class="chip" data-tdur="1500">25m Pomodoro</button>
        <button class="chip" data-tdur="3600">60m</button>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin:0;">
        Tap on your device to Start/Pause. Press &amp; hold to Reset.
      </p>
    `;
    const syncDur = () => {
      const m = Number(document.getElementById('timerMinsInput').value) || 0;
      const s = Number(document.getElementById('timerSecsInput').value) || 0;
      btn.duration_sec = Math.max(1, m * 60 + s);
    };
    document.getElementById('timerMinsInput').addEventListener('input', syncDur);
    document.getElementById('timerSecsInput').addEventListener('input', syncDur);
    sec.querySelectorAll('[data-tdur]').forEach((c) => {
      c.addEventListener('click', () => {
        btn.duration_sec = Number(c.dataset.tdur);
        renderActionSection(btn);
      });
    });
    return;
  }

  let html = '';
  if (btn.type === 'toggle') {
    html += `
      <div class="field">
        <label>Toggle State Binding</label>
        <select id="toggleBindingSelect">
          <option value="custom" ${btn.state_binding === 'custom' ? 'selected' : ''}>Custom Two-State Toggle</option>
          <option value="mic_mute" ${btn.state_binding === 'mic_mute' ? 'selected' : ''}>Live Sync: Windows Mic Mute</option>
          <option value="master_mute" ${btn.state_binding === 'master_mute' ? 'selected' : ''}>Live Sync: Windows Master Mute</option>
          <option value="app_mute" ${btn.state_binding === 'app_mute' ? 'selected' : ''}>Live Sync: Per-App Mute</option>
          <option value="obs_record" ${btn.state_binding === 'obs_record' ? 'selected' : ''}>Live Sync: OBS Recording</option>
          <option value="obs_stream" ${btn.state_binding === 'obs_stream' ? 'selected' : ''}>Live Sync: OBS Streaming</option>
          <option value="obs_replay" ${btn.state_binding === 'obs_replay' ? 'selected' : ''}>Live Sync: OBS Replay Buffer</option>
          <option value="obs_scene" ${btn.state_binding === 'obs_scene' ? 'selected' : ''}>Live Sync: OBS Active Scene</option>
          <option value="obs_mute" ${btn.state_binding === 'obs_mute' ? 'selected' : ''}>Live Sync: OBS Audio Input Mute</option>
        </select>
      </div>
    `;
  }

  btn.action = btn.action || { type: 'hotkey', keys: [], hold_ms: 45 };
  html += `<div id="primaryActionMount" class="panel-section"></div>`;

  if (btn.type === 'toggle' && btn.state_binding === 'custom') {
    btn.off_action = btn.off_action || { type: 'hotkey', keys: [], hold_ms: 45 };
    html += `<div class="divider"></div><div id="offActionMount" class="panel-section"></div>`;
  }

  sec.innerHTML = html;

  const bindingSel = document.getElementById('toggleBindingSelect');
  if (bindingSel) {
    bindingSel.addEventListener('change', (e) => {
      btn.state_binding = e.target.value;
      if (btn.state_binding === 'mic_mute') btn.action = { type: 'mic', mode: 'toggle_mute' };
      if (btn.state_binding === 'master_mute') btn.action = { type: 'volume', mode: 'toggle_mute' };
      if (btn.state_binding === 'obs_record') btn.action = { type: 'obs', mode: 'toggle_record' };
      if (btn.state_binding === 'obs_stream') btn.action = { type: 'obs', mode: 'toggle_stream' };
      if (btn.state_binding === 'obs_replay') btn.action = { type: 'obs', mode: 'toggle_replay' };
      if (btn.state_binding === 'obs_scene') btn.action = { type: 'obs', mode: 'set_scene', scene_name: '' };
      if (btn.state_binding === 'obs_mute') btn.action = { type: 'obs', mode: 'toggle_mute', input_name: '' };
      if (btn.state_binding === 'app_mute') btn.action = { type: 'app_volume', app: 'Discord.exe', mode: 'toggle_mute' };
      renderActionSection(btn);
    });
  }

  renderSingleActionEditor(
    document.getElementById('primaryActionMount'),
    btn.action,
    btn.type === 'toggle' && btn.state_binding === 'custom' ? 'Action When Activated (ON)' : 'Action',
    (updated) => {
      btn.action = updated;
    }
  );

  const offMount = document.getElementById('offActionMount');
  if (offMount) {
    renderSingleActionEditor(offMount, btn.off_action, 'Action When Deactivated (OFF)', (updated) => {
      btn.off_action = updated;
    });
  }
}

function renderSingleActionEditor(container, action, heading, onChange) {
  const types = [
    ['hotkey', 'Hotkey / Soundboard Shortcut'],
    ['multi_action', 'Multi-Action Macro'],
    ['soundboard', 'Built-In Soundboard Clip'],
    ['app_volume', 'Per-App Volume Mixer'],
    ['obs', 'OBS Studio Control'],
    ['window', 'Window Manager (Snap / Monitor)'],
    ['display', 'Display & Dark Mode Controls'],
    ['launch', 'Launch / Focus App or URL'],
    ['media', 'Media Control (Play/Next/Prev)'],
    ['volume', 'Master Volume Control'],
    ['mic', 'Microphone Mute Control'],
    ['audio_device', 'Switch Audio Output Device'],
    ['text', 'Type / Paste Text Snippet'],
    ['shell', 'Run PowerShell / CMD Script'],
    ['webhook', 'Local HTTP Webhook'],
    ['system', 'System Control (Lock PC)'],
    ['profile', 'Switch Deck Profile'],
  ];

  container.innerHTML = `
    <div class="field">
      <label>${escapeHtml(heading)}</label>
      <select class="action-type-select">
        ${types.map(([v, lbl]) => `<option value="${v}" ${action.type === v ? 'selected' : ''}>${lbl}</option>`).join('')}
      </select>
    </div>
    <div class="action-fields panel-section"></div>
  `;

  const typeSel = container.querySelector('.action-type-select');
  const fieldsDiv = container.querySelector('.action-fields');

  typeSel.addEventListener('change', (e) => {
    const next = defaultActionForType(e.target.value);
    onChange(next);
    renderSingleActionEditor(container, next, heading, onChange);
  });

  renderActionFields(fieldsDiv, action, () => {
    renderActionFields(fieldsDiv, action, () => {});
  });
}

function defaultActionForType(type) {
  switch (type) {
    case 'hotkey': return { type: 'hotkey', keys: [], hold_ms: 45 };
    case 'multi_action': return { type: 'multi_action', steps: [{ delay_ms: 0, action: { type: 'hotkey', keys: [], hold_ms: 45 } }] };
    case 'launch': return { type: 'launch', target: '', args: '', working_dir: '', focus_if_running: true, process_match: '', title_match: '' };
    case 'media': return { type: 'media', mode: 'play_pause' };
    case 'volume': return { type: 'volume', mode: 'up', step: 6, level: 50 };
    case 'mic': return { type: 'mic', mode: 'toggle_mute' };
    case 'audio_device': return { type: 'audio_device', mode: 'cycle', device: '', devices: [] };
    case 'text': return { type: 'text', text: '', mode: 'paste', press_enter: false, restore_clipboard: true };
    case 'shell': return { type: 'shell', shell: 'powershell', command: '', hidden: true };
    case 'webhook': return { type: 'webhook', url: 'http://192.168.1.', method: 'POST', headers: {}, body: '' };
    case 'system': return { type: 'system', mode: 'lock_pc' };
    case 'profile': return { type: 'profile', profile_id: state.config.profiles[0]?.id || '' };
    case 'app_volume': return { type: 'app_volume', app: '__active__', mode: 'up', step: 10, level: 50 };
    case 'soundboard': return { type: 'soundboard', mode: 'play', filename: state.soundClips[0]?.filename || '', volume: 1.0, device: '', also_monitor: false, stop_previous: false };
    case 'obs': return { type: 'obs', mode: 'toggle_record', scene_name: '', source_name: '', input_name: '' };
    case 'window': return { type: 'window', mode: 'snap_left' };
    case 'display': return { type: 'display', mode: 'monitors_off' };
    default: return { type: 'hotkey', keys: [], hold_ms: 45 };
  }
}

function renderActionFields(container, action) {
  const t = action.type;

  if (t === 'hotkey') {
    action.keys = action.keys || [];
    const pills = action.keys
      .map((k, idx) => `<span class="kbd-pill">${escapeHtml(k.toUpperCase())}<button data-rm-key="${idx}" title="Remove">×</button></span>`)
      .join('');

    container.innerHTML = `
      <div class="field">
        <label>Key Combination (Hardware Scan Codes)</label>
        <div class="hotkey-box" data-hotkey-box>
          ${pills || '<span style="font-size:12px;color:var(--text-muted);">Click Record and press your shortcut…</span>'}
        </div>
        <div class="row" style="margin-top:4px;">
          <button class="btn primary sm" data-record-btn>● Record Hotkey</button>
          <button class="btn sm" data-clear-keys>Clear</button>
        </div>
      </div>
      <div class="field">
        <label>Quick-Add Extended Keys (Discord / Macros)</label>
        <div class="preset-chips">
          ${['ctrl', 'alt', 'shift', 'win', 'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23', 'f24']
            .map((k) => `<button class="chip" data-add-key="${k}">${k.toUpperCase()}</button>`)
            .join('')}
        </div>
      </div>
      <div class="field">
        <label>Key Hold Duration (ms) — 45–60ms recommended for Discord &amp; games</label>
        <input type="number" data-hold-ms min="15" max="1000" value="${action.hold_ms ?? 45}" />
      </div>
    `;

    const box = container.querySelector('[data-hotkey-box]');
    const recBtn = container.querySelector('[data-record-btn]');

    recBtn.addEventListener('click', () => {
      if (state.recordingHotkey) {
        stopHotkeyRecording();
        renderActionFields(container, action);
        return;
      }
      box.classList.add('recording');
      box.innerHTML = '<span style="font-size:12px;color:#fca5a5;">Press key combo now… (Esc to cancel)</span>';
      recBtn.textContent = '■ Stop Recording';
      startHotkeyRecording((recordedKeys) => {
        action.keys = recordedKeys;
        renderActionFields(container, action);
      });
    });

    container.querySelector('[data-clear-keys]').addEventListener('click', () => {
      action.keys = [];
      renderActionFields(container, action);
    });

    container.querySelectorAll('[data-rm-key]').forEach((b) => {
      b.addEventListener('click', () => {
        action.keys.splice(Number(b.dataset.rmKey), 1);
        renderActionFields(container, action);
      });
    });

    container.querySelectorAll('[data-add-key]').forEach((b) => {
      b.addEventListener('click', () => {
        const k = b.dataset.addKey;
        if (!action.keys.includes(k)) {
          action.keys.push(k);
          renderActionFields(container, action);
        }
      });
    });

    container.querySelector('[data-hold-ms]').addEventListener('input', (e) => {
      action.hold_ms = Number(e.target.value) || 45;
    });
    return;
  }

  if (t === 'multi_action') {
    action.steps = action.steps || [];
    container.innerHTML = `
      <div class="panel-section" data-steps-list></div>
      <button class="btn sm" data-add-step>+ Add Macro Step</button>
    `;
    const list = container.querySelector('[data-steps-list]');
    action.steps.forEach((step, idx) => {
      const card = document.createElement('div');
      card.className = 'macro-step';
      card.innerHTML = `
        <div class="macro-step-head">
          <span>Step ${idx + 1}</span>
          <div class="row" style="flex:0 0 auto;gap:6px;">
            <label style="font-size:11px;color:var(--text-muted);">Delay (ms)</label>
            <input type="number" data-step-delay min="0" max="60000" value="${step.delay_ms ?? 0}" style="width:74px;padding:4px 6px;" />
            <button class="btn danger sm" data-del-step style="padding:3px 7px;">✕</button>
          </div>
        </div>
        <div data-step-mount></div>
      `;
      card.querySelector('[data-step-delay]').addEventListener('input', (e) => {
        step.delay_ms = Number(e.target.value) || 0;
      });
      card.querySelector('[data-del-step]').addEventListener('click', () => {
        action.steps.splice(idx, 1);
        renderActionFields(container, action);
      });
      renderSingleActionEditor(card.querySelector('[data-step-mount]'), step.action, 'Step Action', (updated) => {
        step.action = updated;
      });
      list.appendChild(card);
    });

    container.querySelector('[data-add-step]').addEventListener('click', () => {
      action.steps.push({ delay_ms: 150, action: { type: 'hotkey', keys: [], hold_ms: 45 } });
      renderActionFields(container, action);
    });
    return;
  }

  if (t === 'launch') {
    container.innerHTML = `
      <div class="field">
        <label>Program (.exe), Folder, or URL</label>
        <input type="text" data-f="target" placeholder="C:\\Program Files\\... or https://..." value="${escapeHtml(action.target || '')}" />
      </div>
      <div class="field">
        <label>Arguments (optional)</label>
        <input type="text" data-f="args" value="${escapeHtml(action.args || '')}" />
      </div>
      <label class="checkbox-row">
        <input type="checkbox" data-f="focus_if_running" ${action.focus_if_running !== false ? 'checked' : ''} />
        <span>Focus window if already running</span>
      </label>
      <div class="row">
        <div class="field">
          <label>Process Match (optional)</label>
          <input type="text" data-f="process_match" placeholder="Discord.exe" value="${escapeHtml(action.process_match || '')}" />
        </div>
        <div class="field">
          <label>Title Contains (optional)</label>
          <input type="text" data-f="title_match" value="${escapeHtml(action.title_match || '')}" />
        </div>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'media') {
    container.innerHTML = `
      <div class="field">
        <label>Media Command</label>
        <select data-f="mode">
          <option value="play_pause" ${action.mode === 'play_pause' ? 'selected' : ''}>Play / Pause</option>
          <option value="next" ${action.mode === 'next' ? 'selected' : ''}>Next Track</option>
          <option value="prev" ${action.mode === 'prev' ? 'selected' : ''}>Previous Track</option>
          <option value="stop" ${action.mode === 'stop' ? 'selected' : ''}>Stop</option>
        </select>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'volume') {
    container.innerHTML = `
      <div class="field">
        <label>Volume Action</label>
        <select data-f="mode">
          <option value="up" ${action.mode === 'up' ? 'selected' : ''}>Volume Up</option>
          <option value="down" ${action.mode === 'down' ? 'selected' : ''}>Volume Down</option>
          <option value="toggle_mute" ${action.mode === 'toggle_mute' ? 'selected' : ''}>Toggle Mute</option>
          <option value="mute" ${action.mode === 'mute' ? 'selected' : ''}>Mute</option>
          <option value="unmute" ${action.mode === 'unmute' ? 'selected' : ''}>Unmute</option>
          <option value="set" ${action.mode === 'set' ? 'selected' : ''}>Set Exact Level (%)</option>
        </select>
      </div>
      ${
        action.mode === 'up' || action.mode === 'down'
          ? `<div class="field"><label>Step (%)</label><input type="number" data-f="step" min="1" max="50" value="${action.step ?? 6}" /></div>`
          : ''
      }
      ${
        action.mode === 'set'
          ? `<div class="field"><label>Target Volume (%)</label><input type="number" data-f="level" min="0" max="100" value="${action.level ?? 50}" /></div>`
          : ''
      }
    `;
    bindSimpleFields(container, action, () => renderActionFields(container, action));
    return;
  }

  if (t === 'mic') {
    container.innerHTML = `
      <div class="field">
        <label>Microphone Action</label>
        <select data-f="mode">
          <option value="toggle_mute" ${action.mode === 'toggle_mute' ? 'selected' : ''}>Toggle Mic Mute</option>
          <option value="mute" ${action.mode === 'mute' ? 'selected' : ''}>Mute Mic</option>
          <option value="unmute" ${action.mode === 'unmute' ? 'selected' : ''}>Unmute Mic</option>
        </select>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'audio_device') {
    container.innerHTML = `
      <div class="field">
        <label>Audio Output Switch Mode</label>
        <select data-f="mode">
          <option value="cycle" ${action.mode === 'cycle' ? 'selected' : ''}>Cycle Next Active Output Device</option>
          <option value="set" ${action.mode === 'set' ? 'selected' : ''}>Switch to Specific Device</option>
        </select>
      </div>
      ${
        action.mode === 'set'
          ? `<div class="field">
              <label>Output Device</label>
              <select data-f="device">
                <option value="">Select output device…</option>
                ${state.audioDevices
                  .map(
                    (d) =>
                      `<option value="${escapeHtml(d.id)}" ${action.device === d.id ? 'selected' : ''}>${escapeHtml(d.name)}${d.is_default ? ' (Current)' : ''}</option>`
                  )
                  .join('')}
              </select>
            </div>`
          : ''
      }
    `;
    bindSimpleFields(container, action, () => renderActionFields(container, action));
    return;
  }

  if (t === 'text') {
    container.innerHTML = `
      <div class="field">
        <label>Text Snippet</label>
        <textarea rows="3" data-f="text" placeholder="Text to type or paste…">${escapeHtml(action.text || '')}</textarea>
      </div>
      <div class="field">
        <label>Input Method</label>
        <select data-f="mode">
          <option value="paste" ${action.mode !== 'type' ? 'selected' : ''}>Clipboard Paste (Fastest, preserves emoji)</option>
          <option value="type" ${action.mode === 'type' ? 'selected' : ''}>Direct Unicode Typing (SendInput)</option>
        </select>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" data-f="press_enter" ${action.press_enter ? 'checked' : ''} />
        <span>Press Enter after inserting text</span>
      </label>
      <label class="checkbox-row">
        <input type="checkbox" data-f="restore_clipboard" ${action.restore_clipboard !== false ? 'checked' : ''} />
        <span>Restore previous clipboard after paste</span>
      </label>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'shell') {
    container.innerHTML = `
      <div class="field">
        <label>Shell</label>
        <select data-f="shell">
          <option value="powershell" ${action.shell !== 'cmd' ? 'selected' : ''}>PowerShell</option>
          <option value="cmd" ${action.shell === 'cmd' ? 'selected' : ''}>Command Prompt (CMD)</option>
        </select>
      </div>
      <div class="field">
        <label>Command / Script</label>
        <textarea rows="3" data-f="command" style="font-family:var(--mono);" placeholder="e.g. Start-Process notepad">${escapeHtml(action.command || '')}</textarea>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" data-f="hidden" ${action.hidden !== false ? 'checked' : ''} />
        <span>Run hidden (no console window flash)</span>
      </label>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'webhook') {
    container.innerHTML = `
      <div class="row">
        <div class="field" style="flex:0 0 95px;">
          <label>Method</label>
          <select data-f="method">
            ${['POST', 'GET', 'PUT', 'DELETE'].map((m) => `<option value="${m}" ${action.method === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Local HTTP URL</label>
          <input type="text" data-f="url" value="${escapeHtml(action.url || '')}" />
        </div>
      </div>
      <div class="field">
        <label>JSON Body (optional)</label>
        <textarea rows="3" data-f="body" style="font-family:var(--mono);">${escapeHtml(typeof action.body === 'string' ? action.body : JSON.stringify(action.body || ''))}</textarea>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'system') {
    container.innerHTML = `
      <div class="field">
        <label>System Command</label>
        <select data-f="mode">
          <option value="lock_pc" selected>Lock Windows PC</option>
        </select>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'profile') {
    container.innerHTML = `
      <div class="field">
        <label>Target Profile</label>
        <select data-f="profile_id">
          ${state.config.profiles
            .map((p) => `<option value="${escapeHtml(p.id)}" ${action.profile_id === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
            .join('')}
        </select>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'app_volume') {
    const sessOpts = state.audioSessions
      .map((s) => `<option value="${escapeHtml(s.process)}" ${action.app === s.process ? 'selected' : ''}>${escapeHtml(s.process)} (${s.volume}%)</option>`)
      .join('');
    container.innerHTML = `
      <div class="field">
        <label>Target Application</label>
        <input type="text" data-f="app" placeholder="__active__ or Discord.exe / Spotify.exe" value="${escapeHtml(action.app || '__active__')}" />
        <select id="pickAudioSessionSel" style="margin-top:4px;">
          <option value="">Quick-pick active audio app…</option>
          <option value="__active__">Currently Focused Window (__active__)</option>
          ${sessOpts}
        </select>
      </div>
      <div class="field">
        <label>Action</label>
        <select data-f="mode">
          <option value="up" ${action.mode === 'up' ? 'selected' : ''}>Volume Up</option>
          <option value="down" ${action.mode === 'down' ? 'selected' : ''}>Volume Down</option>
          <option value="toggle_mute" ${action.mode === 'toggle_mute' ? 'selected' : ''}>Toggle Mute</option>
          <option value="mute" ${action.mode === 'mute' ? 'selected' : ''}>Mute</option>
          <option value="unmute" ${action.mode === 'unmute' ? 'selected' : ''}>Unmute</option>
          <option value="set" ${action.mode === 'set' ? 'selected' : ''}>Set Exact Level (%)</option>
        </select>
      </div>
      ${action.mode === 'up' || action.mode === 'down' ? `<div class="field"><label>Step (%)</label><input type="number" data-f="step" min="1" max="50" value="${action.step ?? 10}" /></div>` : ''}
      ${action.mode === 'set' ? `<div class="field"><label>Level (%)</label><input type="number" data-f="level" min="0" max="100" value="${action.level ?? 50}" /></div>` : ''}
    `;
    bindSimpleFields(container, action, () => renderActionFields(container, action));
    container.querySelector('#pickAudioSessionSel').addEventListener('change', (e) => {
      if (!e.target.value) return;
      action.app = e.target.value;
      renderActionFields(container, action);
    });
    return;
  }

  if (t === 'soundboard') {
    container.innerHTML = `
      <div class="field">
        <label>Soundboard Action</label>
        <select data-f="mode">
          <option value="play" ${action.mode !== 'stop_all' ? 'selected' : ''}>Play Audio Clip</option>
          <option value="stop_all" ${action.mode === 'stop_all' ? 'selected' : ''}>Stop All Playing Sounds</option>
        </select>
      </div>
      ${
        action.mode !== 'stop_all'
          ? `
        <div class="field">
          <label>Audio Clip (.mp3, .wav, .ogg, .flac)</label>
          <select data-f="filename">
            <option value="">Select uploaded clip…</option>
            ${state.soundClips.map((c) => `<option value="${escapeHtml(c.filename)}" ${action.filename === c.filename ? 'selected' : ''}>${escapeHtml(c.filename)} (${c.size_kb} KB)</option>`).join('')}
          </select>
          <input type="file" id="soundUploadInput" accept=".mp3,.wav,.ogg,.flac" style="margin-top:4px;" />
        </div>
        <div class="field">
          <label>Output Device (e.g. VB-Cable Input or Default Speakers)</label>
          <select data-f="device">
            <option value="">Default Windows Output</option>
            ${state.soundDevices.map((d) => `<option value="${escapeHtml(d.name)}" ${action.device === d.name ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Volume Gain (${Math.round((action.volume ?? 1.0) * 100)}%)</label>
          <input type="range" data-f="volume" min="0.1" max="1.8" step="0.05" value="${action.volume ?? 1.0}" />
        </div>
        <label class="checkbox-row">
          <input type="checkbox" data-f="also_monitor" ${action.also_monitor ? 'checked' : ''} />
          <span>Also play on Default Speakers (monitor)</span>
        </label>
        <label class="checkbox-row">
          <input type="checkbox" data-f="stop_previous" ${action.stop_previous ? 'checked' : ''} />
          <span>Stop previous sounds before playing</span>
        </label>
      `
          : ''
      }
    `;
    bindSimpleFields(container, action, () => renderActionFields(container, action));
    const up = container.querySelector('#soundUploadInput');
    if (up) {
      up.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('file', file);
        try {
          const resp = await fetch('/api/soundboard/upload', {
            method: 'POST',
            headers: { 'X-GlassDeck-Request': '1' },
            body: fd,
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.detail || 'Upload failed');
          state.soundClips.unshift({ filename: data.filename, size_kb: Math.round(file.size / 1024) });
          action.filename = data.filename;
          showToast('Sound clip uploaded');
          renderActionFields(container, action);
        } catch (err) {
          showToast(err.message, true);
        }
      });
    }
    return;
  }

  if (t === 'obs') {
    const scenes = state.obsState?.scenes || [];
    const inputs = state.obsState?.inputs || [];
    container.innerHTML = `
      <div class="field">
        <label>OBS Command (${state.obsState?.connected ? 'Connected' : 'Configure in OBS Settings'})</label>
        <select data-f="mode">
          <option value="set_scene" ${action.mode === 'set_scene' ? 'selected' : ''}>Switch Scene</option>
          <option value="toggle_record" ${action.mode === 'toggle_record' ? 'selected' : ''}>Toggle Recording</option>
          <option value="toggle_stream" ${action.mode === 'toggle_stream' ? 'selected' : ''}>Toggle Streaming</option>
          <option value="save_replay" ${action.mode === 'save_replay' ? 'selected' : ''}>Save Replay Buffer</option>
          <option value="toggle_replay" ${action.mode === 'toggle_replay' ? 'selected' : ''}>Toggle Replay Buffer</option>
          <option value="toggle_mute" ${action.mode === 'toggle_mute' ? 'selected' : ''}>Toggle Audio Input Mute</option>
          <option value="toggle_source" ${action.mode === 'toggle_source' ? 'selected' : ''}>Toggle Source Visibility</option>
        </select>
      </div>
      ${
        action.mode === 'set_scene' || action.mode === 'toggle_source'
          ? `<div class="field">
              <label>Scene Name</label>
              <input type="text" data-f="scene_name" list="obsScenesDatalist" placeholder="Scene name" value="${escapeHtml(action.scene_name || '')}" />
              <datalist id="obsScenesDatalist">${scenes.map((s) => `<option value="${escapeHtml(s)}"></option>`).join('')}</datalist>
            </div>`
          : ''
      }
      ${
        action.mode === 'toggle_source'
          ? `<div class="field"><label>Source Name</label><input type="text" data-f="source_name" placeholder="Webcam / Overlay" value="${escapeHtml(action.source_name || '')}" /></div>`
          : ''
      }
      ${
        action.mode === 'toggle_mute'
          ? `<div class="field">
              <label>OBS Audio Input Name</label>
              <input type="text" data-f="input_name" list="obsInputsDatalist" placeholder="Mic/Aux" value="${escapeHtml(action.input_name || '')}" />
              <datalist id="obsInputsDatalist">${inputs.map((i) => `<option value="${escapeHtml(i)}"></option>`).join('')}</datalist>
            </div>`
          : ''
      }
    `;
    bindSimpleFields(container, action, () => renderActionFields(container, action));
    return;
  }

  if (t === 'window') {
    container.innerHTML = `
      <div class="field">
        <label>Window Action (Applies to Active Window)</label>
        <select data-f="mode">
          <option value="snap_left" ${action.mode === 'snap_left' ? 'selected' : ''}>Snap Left Half</option>
          <option value="snap_right" ${action.mode === 'snap_right' ? 'selected' : ''}>Snap Right Half</option>
          <option value="next_monitor" ${action.mode === 'next_monitor' ? 'selected' : ''}>Move to Next Monitor</option>
          <option value="maximize" ${action.mode === 'maximize' ? 'selected' : ''}>Maximize / Restore</option>
          <option value="minimize" ${action.mode === 'minimize' ? 'selected' : ''}>Minimize</option>
          <option value="toggle_topmost" ${action.mode === 'toggle_topmost' ? 'selected' : ''}>Toggle Always-on-Top</option>
          <option value="minimize_others" ${action.mode === 'minimize_others' ? 'selected' : ''}>Minimize All Other Windows</option>
        </select>
      </div>
    `;
    bindSimpleFields(container, action);
    return;
  }

  if (t === 'display') {
    container.innerHTML = `
      <div class="field">
        <label>Display &amp; Power Action</label>
        <select data-f="mode">
          <option value="monitors_off" ${action.mode === 'monitors_off' ? 'selected' : ''}>Turn Off Monitors</option>
          <option value="toggle_dark_mode" ${action.mode === 'toggle_dark_mode' ? 'selected' : ''}>Toggle Windows Dark / Light Mode</option>
          <option value="display_extend" ${action.mode === 'display_extend' ? 'selected' : ''}>Displays: Extend</option>
          <option value="display_internal" ${action.mode === 'display_internal' ? 'selected' : ''}>Displays: PC Screen Only</option>
          <option value="display_external" ${action.mode === 'display_external' ? 'selected' : ''}>Displays: Second Screen Only</option>
          <option value="display_clone" ${action.mode === 'display_clone' ? 'selected' : ''}>Displays: Duplicate</option>
        </select>
      </div>
    `;
    bindSimpleFields(container, action);
  }
}

function bindSimpleFields(container, obj, onModeChange = null) {
  container.querySelectorAll('[data-f]').forEach((el) => {
    const key = el.dataset.f;
    const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      if (el.type === 'checkbox') {
        obj[key] = el.checked;
      } else if (el.type === 'number') {
        obj[key] = Number(el.value);
      } else {
        obj[key] = el.value;
      }
      if (key === 'mode' && onModeChange) onModeChange();
    });
  });
}

// ---------- Interactive Hotkey Recorder ----------

function normalizeKeyboardEventKey(e) {
  const code = e.code || '';
  if (code.startsWith('Key')) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) {
    const map = {
      Numpad0: 'num0', Numpad1: 'num1', Numpad2: 'num2', Numpad3: 'num3', Numpad4: 'num4',
      Numpad5: 'num5', Numpad6: 'num6', Numpad7: 'num7', Numpad8: 'num8', Numpad9: 'num9',
      NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummul',
      NumpadDivide: 'numdiv', NumpadDecimal: 'numdec', NumpadEnter: 'numenter',
    };
    return map[code] || code.toLowerCase();
  }
  const codeMap = {
    Space: 'space', Enter: 'enter', Tab: 'tab', Backspace: 'backspace', Delete: 'delete',
    Insert: 'insert', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown',
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
    PrintScreen: 'printscreen', Pause: 'pause',
  };
  if (codeMap[code]) return codeMap[code];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code.toLowerCase();
  return null;
}

function handleRecordKeyDown(e) {
  if (!state.recordingHotkey) return;
  e.preventDefault();
  e.stopPropagation();

  if (e.code === 'Escape') {
    stopHotkeyRecording();
    renderInspector();
    return;
  }

  // Wait until a non-modifier key is pressed to complete the combo
  const isModOnly = ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key);
  if (isModOnly) return;

  const keys = [];
  if (e.ctrlKey) keys.push('ctrl');
  if (e.altKey) keys.push('alt');
  if (e.shiftKey) keys.push('shift');
  if (e.metaKey) keys.push('win');

  const mainKey = normalizeKeyboardEventKey(e);
  if (mainKey && !keys.includes(mainKey)) keys.push(mainKey);

  const cb = state.recordingCallback;
  stopHotkeyRecording();
  if (cb && keys.length) cb(keys);
}

function startHotkeyRecording(callback) {
  state.recordingHotkey = true;
  state.recordingCallback = callback;
  window.addEventListener('keydown', handleRecordKeyDown, true);
}

function stopHotkeyRecording() {
  state.recordingHotkey = false;
  state.recordingCallback = null;
  window.removeEventListener('keydown', handleRecordKeyDown, true);
}

// ---------- Sidebar, Toolbar & Modal Events ----------

els.profileList.addEventListener('click', (e) => {
  if (e.target.closest('.inline-rename-input')) return;
  const item = e.target.closest('[data-profile-id]');
  if (!item) return;
  state.profileId = item.dataset.profileId;
  state.pageIndex = 0;
  state.folderStack = [];
  state.selectedSlot = null;
  renderAll();
});

els.addProfileBtn.addEventListener('click', () => {
  const newProf = {
    id: uid('prof'),
    name: `Profile ${state.config.profiles.length + 1}`,
    cols: 5,
    rows: 3,
    auto_switch_apps: [],
    pages: [{ id: uid('page'), name: 'Page 1', buttons: {} }],
  };
  state.config.profiles.push(newProf);
  state.profileId = newProf.id;
  state.pageIndex = 0;
  state.folderStack = [];
  state.selectedSlot = null;
  renderAll();
});

// Community Preset Profile Gallery
function openPresetModal() {
  els.presetGallery.innerHTML = PRESET_PROFILES.map(
    (pr) => `
    <button type="button" class="preset-card" data-preset-key="${escapeHtml(pr.key)}">
      <div class="preset-card-head">
        <span class="preset-card-title">${escapeHtml(pr.name)}</span>
        <span class="preset-badge">${escapeHtml(pr.badge)} · ${escapeHtml(pr.grid)}</span>
      </div>
      <div class="preset-card-desc">${escapeHtml(pr.description)}</div>
    </button>`
  ).join('');
  els.presetModal.classList.remove('hidden');
}

els.presetModalBtn.addEventListener('click', openPresetModal);
els.closePresetModalBtn.addEventListener('click', () => els.presetModal.classList.add('hidden'));
els.presetModal.addEventListener('click', (e) => {
  if (e.target === els.presetModal) els.presetModal.classList.add('hidden');
});
els.presetGallery.addEventListener('click', async (e) => {
  const card = e.target.closest('[data-preset-key]');
  if (!card) return;
  const preset = PRESET_PROFILES.find((p) => p.key === card.dataset.presetKey);
  if (!preset) return;
  const newProf = preset.build();
  state.config.profiles.push(newProf);
  state.profileId = newProf.id;
  state.pageIndex = 0;
  state.folderStack = [];
  state.selectedSlot = null;
  els.presetModal.classList.add('hidden');
  renderAll();
  await saveConfig(true);
  showToast(`Added preset: ${newProf.name}`);
});

els.profileNameInput.addEventListener('input', (e) => {
  const prof = getProfile();
  if (prof) {
    prof.name = e.target.value;
    renderSidebar();
    renderPreview();
  }
});

els.gridPresets.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  const prof = getProfile();
  prof.cols = Number(chip.dataset.cols);
  prof.rows = Number(chip.dataset.rows);
  renderAll();
});

els.colsInput.addEventListener('change', (e) => {
  const prof = getProfile();
  prof.cols = Math.max(1, Math.floor(Number(e.target.value) || 5));
  renderAll();
});

els.rowsInput.addEventListener('change', (e) => {
  const prof = getProfile();
  prof.rows = Math.max(1, Math.floor(Number(e.target.value) || 3));
  renderAll();
});

els.colsDecBtn.addEventListener('click', () => {
  const prof = getProfile();
  prof.cols = Math.max(1, (Number(prof.cols) || 5) - 1);
  renderAll();
});

els.colsIncBtn.addEventListener('click', () => {
  const prof = getProfile();
  prof.cols = Math.max(1, (Number(prof.cols) || 5) + 1);
  renderAll();
});

els.rowsDecBtn.addEventListener('click', () => {
  const prof = getProfile();
  prof.rows = Math.max(1, (Number(prof.rows) || 3) - 1);
  renderAll();
});

els.rowsIncBtn.addEventListener('click', () => {
  const prof = getProfile();
  prof.rows = Math.max(1, (Number(prof.rows) || 3) + 1);
  renderAll();
});

els.gapRangeInput.addEventListener('input', (e) => {
  state.config.settings = state.config.settings || {};
  state.config.settings.button_gap_px = Number(e.target.value);
  els.gapValText.textContent = `${e.target.value}px`;
  renderPreview();
});

els.radiusRangeInput.addEventListener('input', (e) => {
  state.config.settings = state.config.settings || {};
  state.config.settings.button_radius_px = Number(e.target.value);
  els.radiusValText.textContent = `${e.target.value}px`;
  renderPreview();
});

els.deckBgColorInput.addEventListener('input', (e) => {
  state.config.settings = state.config.settings || {};
  state.config.settings.bg_color = e.target.value;
  els.deckBgColorHex.value = e.target.value;
  renderPreview();
});

els.deckBgColorHex.addEventListener('change', (e) => {
  state.config.settings = state.config.settings || {};
  const val = e.target.value.trim() || '#09090b';
  state.config.settings.bg_color = val;
  if (/^#[0-9a-fA-F]{6}$/.test(val)) els.deckBgColorInput.value = val;
  renderPreview();
});

els.showStatusBarToggle.addEventListener('change', (e) => {
  state.config.settings = state.config.settings || {};
  state.config.settings.show_status_bar = e.target.checked;
});

els.autoSwitchInput.addEventListener('input', (e) => {
  const prof = getProfile();
  prof.auto_switch_apps = e.target.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
});

els.openAppsSelect.addEventListener('change', (e) => {
  const app = e.target.value;
  if (!app) return;
  const prof = getProfile();
  prof.auto_switch_apps = prof.auto_switch_apps || [];
  if (!prof.auto_switch_apps.includes(app)) {
    prof.auto_switch_apps.push(app);
    els.autoSwitchInput.value = prof.auto_switch_apps.join(', ');
  }
  e.target.value = '';
});

els.refreshAppsBtn.addEventListener('click', refreshRunningApps);

els.deleteProfileBtn.addEventListener('click', () => {
  if (state.config.profiles.length <= 1) return;
  state.config.profiles = state.config.profiles.filter((p) => p.id !== state.profileId);
  state.profileId = state.config.profiles[0].id;
  state.pageIndex = 0;
  state.folderStack = [];
  state.selectedSlot = null;
  renderAll();
});

els.pageList.addEventListener('click', (e) => {
  if (e.target.closest('.inline-rename-input')) return;
  const delBtn = e.target.closest('[data-del-page]');
  if (delBtn) {
    e.stopPropagation();
    const prof = getProfile();
    if (prof.pages.length <= 1) return;
    prof.pages.splice(Number(delBtn.dataset.delPage), 1);
    state.pageIndex = Math.max(0, Math.min(state.pageIndex, prof.pages.length - 1));
    state.folderStack = [];
    state.selectedSlot = null;
    renderAll();
    return;
  }
  const item = e.target.closest('[data-page-idx]');
  if (!item) return;
  state.pageIndex = Number(item.dataset.pageIdx);
  state.folderStack = [];
  state.selectedSlot = null;
  renderAll();
});

els.addPageBtn.addEventListener('click', () => {
  const prof = getProfile();
  prof.pages.push({ id: uid('page'), name: `Page ${prof.pages.length + 1}`, buttons: {} });
  state.pageIndex = prof.pages.length - 1;
  state.folderStack = [];
  state.selectedSlot = null;
  renderAll();
});

els.editorBreadcrumb.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-crumb]');
  if (!btn) return;
  const idx = Number(btn.dataset.crumb);
  if (idx < 0) {
    state.folderStack = [];
  } else {
    state.folderStack = state.folderStack.slice(0, idx + 1);
  }
  state.selectedSlot = null;
  renderAll();
});

els.orientationToggleBtn.addEventListener('click', () => {
  state.portraitPreview = !state.portraitPreview;
  renderPreview();
});

els.openFolderBtn.addEventListener('click', () => {
  const sel = getSelectedButton();
  if (sel && sel.type === 'folder') {
    openSelectedFolder(state.selectedSlot, sel);
  }
});

els.clearSlotBtn.addEventListener('click', () => {
  if (state.selectedSlot === null) return;
  delete getActiveButtonsMap()[String(state.selectedSlot)];
  state.selectedSlot = null;
  renderPreview();
  renderInspector();
});

els.testActionBtn.addEventListener('click', async () => {
  const btn = getSelectedButton();
  if (!btn) return;
  try {
    const resp = await fetch('/api/actions/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GlassDeck-Request': '1',
      },
      body: JSON.stringify({ button: btn }),
    });
    const res = await resp.json();
    if (res.ok === false) {
      showToast(res.error || 'Action failed', true);
    } else {
      showToast('Action executed on Windows');
    }
  } catch {
    showToast('Failed to test action', true);
  }
});

els.autoSwitchToggle.addEventListener('change', (e) => {
  state.config.settings = state.config.settings || {};
  state.config.settings.auto_switch_enabled = e.target.checked;
  saveConfig(true);
});

if (els.themeSwitcher) {
  els.themeSwitcher.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-ui-theme]');
    if (!pill) return;
    const theme = pill.dataset.uiTheme;
    applyUiTheme(theme);
    if (state.config) {
      state.config.settings = state.config.settings || {};
      state.config.settings.ui_theme = theme;
      saveConfig(true);
    }
  });
}

els.saveBtn.addEventListener('click', () => saveConfig(false));

// Import / Export JSON
els.exportBtn.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.config, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `glassdeck-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

els.importBtn.addEventListener('click', () => els.importFileInput.click());
els.importFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.profiles)) throw new Error('Invalid GlassDeck JSON');

    // Inspect imported JSON for potentially dangerous executable actions before saving
    let shellCount = 0;
    let launchCount = 0;
    let webhookCount = 0;
    const scanAction = (act) => {
      if (!act || typeof act !== 'object') return;
      const t = String(act.type || '').toLowerCase();
      if (t === 'shell') shellCount++;
      else if (t === 'launch') launchCount++;
      else if (t === 'webhook') webhookCount++;
      else if (t === 'multi_action' && Array.isArray(act.steps)) {
        act.steps.forEach((st) => scanAction(st?.action));
      }
    };
    const scanButtons = (map) => {
      if (!map || typeof map !== 'object') return;
      Object.values(map).forEach((b) => {
        if (!b || typeof b !== 'object') return;
        scanAction(b.action);
        scanAction(b.off_action);
        if (b.type === 'folder' && b.folder?.buttons) scanButtons(b.folder.buttons);
      });
    };
    parsed.profiles.forEach((p) => (p.pages || []).forEach((pg) => scanButtons(pg.buttons)));

    if (shellCount + launchCount + webhookCount > 0) {
      const parts = [];
      if (shellCount) parts.push(`${shellCount} shell command(s)`);
      if (launchCount) parts.push(`${launchCount} app launch action(s)`);
      if (webhookCount) parts.push(`${webhookCount} HTTP webhook(s)`);
      const ok = window.confirm(
        `Security Notice: This JSON file contains ${parts.join(', ')}.\n\nOnly import deck backups from sources you trust. Continue importing?`
      );
      if (!ok) {
        e.target.value = '';
        return;
      }
    }

    state.config = parsed;
    state.profileId = state.config.profiles[0]?.id || null;
    state.pageIndex = 0;
    state.folderStack = [];
    state.selectedSlot = null;
    await saveConfig(false);
    renderAll();
  } catch (err) {
    showToast(err.message || 'Import failed', true);
  }
  e.target.value = '';
});

// Pair QR Modal
async function openPairModal() {
  const resp = await fetch('/api/info');
  const info = await resp.json();
  els.qrImage.src = info.qr_data_url || '';
  els.pairPinText.textContent = info.pin || '------';
  els.pairUrlText.textContent = info.pair_url || (info.lan_urls || [])[0] || '';
  els.pairModal.classList.remove('hidden');
}

els.pairModalBtn.addEventListener('click', openPairModal);
els.closePairModalBtn.addEventListener('click', () => els.pairModal.classList.add('hidden'));
els.pairModal.addEventListener('click', (e) => {
  if (e.target === els.pairModal) els.pairModal.classList.add('hidden');
});

async function regeneratePin(revoke) {
  const resp = await fetch('/api/pin/regenerate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-GlassDeck-Request': '1',
    },
    body: JSON.stringify({ revoke_tokens: revoke }),
  });
  const data = await resp.json();
  els.qrImage.src = data.qr_data_url || '';
  els.pairPinText.textContent = data.pin || '------';
  els.pairUrlText.textContent = data.pair_url || '';
  showToast(revoke ? 'New PIN generated & old devices revoked' : 'New PIN generated');
}

els.regenPinBtn.addEventListener('click', () => regeneratePin(false));
els.revokeDevicesBtn.addEventListener('click', () => regeneratePin(true));

// OBS Settings Modal
async function openObsModal() {
  const obsCfg = state.config.settings?.obs || { enabled: false, host: '127.0.0.1', port: 4455, password: '' };
  els.obsEnabledInput.checked = Boolean(obsCfg.enabled);
  els.obsHostInput.value = obsCfg.host || '127.0.0.1';
  els.obsPortInput.value = obsCfg.port || 4455;
  els.obsPassInput.value = '';
  els.obsPassInput.placeholder = obsCfg.has_password
    ? 'Password saved (leave blank to keep)'
    : 'Leave blank if auth disabled in OBS';
  try {
    const resp = await fetch('/api/obs/state');
    const data = await resp.json();
    state.obsState = data.obs || state.obsState;
  } catch {}
  els.obsStatusBanner.textContent = state.obsState.connected
    ? `Connected · ${state.obsState.scenes?.length || 0} scenes · Scene: ${state.obsState.current_scene || '—'}`
    : state.obsState.enabled
      ? `Disconnected${state.obsState.last_error ? ` (${state.obsState.last_error})` : ''}`
      : 'Status: Disabled';
  els.obsModal.classList.remove('hidden');
}

els.obsModalBtn.addEventListener('click', openObsModal);
els.closeObsModalBtn.addEventListener('click', () => els.obsModal.classList.add('hidden'));
els.obsModal.addEventListener('click', (e) => {
  if (e.target === els.obsModal) els.obsModal.classList.add('hidden');
});

els.saveObsBtn.addEventListener('click', async () => {
  state.config.settings = state.config.settings || {};
  state.config.settings.obs = {
    enabled: els.obsEnabledInput.checked,
    host: els.obsHostInput.value.trim() || '127.0.0.1',
    port: Number(els.obsPortInput.value) || 4455,
    password: els.obsPassInput.value,
  };
  await saveConfig(false);
  setTimeout(openObsModal, 700);
});

// GitHub Updates Modal
async function runUpdateCheck() {
  els.updateStatusBanner.textContent = 'Checking GitHub for updates…';
  els.updateDetailsBox.innerHTML = '';
  els.pullUpdateBtn.disabled = true;
  try {
    const resp = await fetch('/api/updates/check');
    const data = await resp.json();
    if (!resp.ok || data.ok === false) {
      els.updateStatusBanner.textContent = data.error || 'Failed to check for updates';
      return;
    }

    const cur = `v${data.current_version || '1.0.0'}${data.local_commit ? ` (${data.local_commit})` : ''}`;
    const lat = `v${data.latest_version || '1.0.0'}${data.remote_commit ? ` (${data.remote_commit})` : ''}`;
    if (data.release_url) els.viewGithubReleaseLink.href = data.release_url;

    if (data.update_available) {
      els.updateStatusBanner.textContent = `Update available: ${lat}`;
      els.pullUpdateBtn.textContent = data.can_git_pull ? 'Pull Update (git pull)' : 'Download & Apply Update';
      els.pullUpdateBtn.disabled = false;
    } else {
      els.updateStatusBanner.textContent = `Up to date ✓ (${cur})`;
      els.pullUpdateBtn.textContent = 'Force Re-Sync from GitHub';
      els.pullUpdateBtn.disabled = false;
    }

    let detailsHtml = `
      <div><strong>Installed:</strong> ${escapeHtml(cur)}</div>
      <div><strong>Latest on GitHub:</strong> ${escapeHtml(lat)}</div>
    `;
    if (data.remote_commit_msg) {
      detailsHtml += `<div><strong>Latest commit:</strong> ${escapeHtml(data.remote_commit_msg)}</div>`;
    }
    if (data.release_notes) {
      detailsHtml += `<div style="max-height:110px;overflow-y:auto;padding:8px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);white-space:pre-wrap;font-size:12px;">${escapeHtml(data.release_notes)}</div>`;
    }
    els.updateDetailsBox.innerHTML = detailsHtml;
  } catch {
    els.updateStatusBanner.textContent = 'Could not reach local agent to check updates';
  }
}

els.updateModalBtn.addEventListener('click', () => {
  els.updateModal.classList.remove('hidden');
  runUpdateCheck();
});
els.closeUpdateModalBtn.addEventListener('click', () => els.updateModal.classList.add('hidden'));
els.updateModal.addEventListener('click', (e) => {
  if (e.target === els.updateModal) els.updateModal.classList.add('hidden');
});
els.recheckUpdateBtn.addEventListener('click', runUpdateCheck);

els.pullUpdateBtn.addEventListener('click', async () => {
  els.pullUpdateBtn.disabled = true;
  els.updateStatusBanner.textContent = 'Pulling latest version from GitHub…';
  try {
    const resp = await fetch('/api/updates/apply', {
      method: 'POST',
      headers: { 'X-GlassDeck-Request': '1' },
    });
    const data = await resp.json();
    if (!resp.ok || data.ok === false) {
      els.updateStatusBanner.textContent = data.error || 'Update failed';
      showToast(data.error || 'Update failed', true);
      els.pullUpdateBtn.disabled = false;
      return;
    }
    els.updateStatusBanner.textContent = data.message || 'Update complete!';
    showToast(data.updated ? 'Updated from GitHub! Reloading…' : 'Already up to date');
    if (data.updated) {
      setTimeout(() => window.location.reload(), 1400);
    } else {
      els.pullUpdateBtn.disabled = false;
    }
  } catch {
    els.updateStatusBanner.textContent = 'Failed to apply update';
    showToast('Failed to apply update', true);
    els.pullUpdateBtn.disabled = false;
  }
});

// ---------- iOS-Style Live Reflow Tile Drag & Drop ----------

const tileDrag = {
  tracking: false,
  active: false,
  settling: false,
  pointerId: null,
  srcSlot: null,
  placeholderSlot: null,
  draggedBtn: null,
  workingMap: null,
  srcEl: null,
  ghostEl: null,
  startX: 0,
  startY: 0,
  offsetX: 0,
  offsetY: 0,
  hoverPageEl: null,
};

function startTilePointerTrack(e, slot, el) {
  if (tileDrag.settling) return;
  e.preventDefault();
  closeContextMenu();
  const rect = el.getBoundingClientRect();
  tileDrag.tracking = true;
  tileDrag.active = false;
  tileDrag.pointerId = e.pointerId;
  tileDrag.srcSlot = slot;
  tileDrag.placeholderSlot = slot;
  tileDrag.draggedBtn = null;
  tileDrag.workingMap = null;
  tileDrag.srcEl = el;
  tileDrag.startX = e.clientX;
  tileDrag.startY = e.clientY;
  tileDrag.offsetX = e.clientX - rect.left;
  tileDrag.offsetY = e.clientY - rect.top;
  tileDrag.hoverPageEl = null;
}

// Prevent native browser/WebView2 image/element drag inside the preview grid
els.previewGrid.addEventListener('dragstart', (e) => e.preventDefault());

function clearTileDragHighlights() {
  if (tileDrag.hoverPageEl) {
    tileDrag.hoverPageEl.classList.remove('drag-over');
    tileDrag.hoverPageEl = null;
  }
}

function resetTileDragState() {
  clearTileDragHighlights();
  if (tileDrag.ghostEl) {
    tileDrag.ghostEl.remove();
    tileDrag.ghostEl = null;
  }
  els.previewGrid.classList.remove('rearranging');
  tileDrag.tracking = false;
  tileDrag.active = false;
  tileDrag.settling = false;
  tileDrag.pointerId = null;
  tileDrag.srcSlot = null;
  tileDrag.placeholderSlot = null;
  tileDrag.draggedBtn = null;
  tileDrag.workingMap = null;
  tileDrag.srcEl = null;
  document.body.style.cursor = '';
}

function renderPreviewWithFlip() {
  const beforeRects = new Map();
  els.previewGrid.querySelectorAll('.deck-key[data-btn-id]').forEach((node) => {
    beforeRects.set(node.dataset.btnId, node.getBoundingClientRect());
  });

  renderPreview();

  els.previewGrid.querySelectorAll('.deck-key[data-btn-id]').forEach((node) => {
    const oldRect = beforeRects.get(node.dataset.btnId);
    if (!oldRect) return;
    const newRect = node.getBoundingClientRect();
    const dx = oldRect.left - newRect.left;
    const dy = oldRect.top - newRect.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      node.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: 220,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }
      );
    }
  });
}

function shiftPlaceholderTo(targetSlot) {
  const map = tileDrag.workingMap;
  if (!map || targetSlot === tileDrag.placeholderSlot) return false;

  const minSlot = state.folderStack.length > 0 ? 1 : 0;
  const prof = getProfile();
  const totalSlots = (prof?.cols || 5) * (prof?.rows || 3);
  if (targetSlot < minSlot || targetSlot >= totalSlots) return false;

  // Target slot is empty: simply move placeholder there (iOS free-placement)
  if (!map[String(targetSlot)]) {
    tileDrag.placeholderSlot = targetSlot;
    return true;
  }

  // Target slot is occupied: shift contiguous tiles toward placeholderSlot
  const step = tileDrag.placeholderSlot < targetSlot ? -1 : 1;
  let emptySlot = -1;
  for (let s = targetSlot + step; s >= minSlot && s < totalSlots; s += step) {
    if (!map[String(s)]) {
      emptySlot = s;
      break;
    }
  }
  if (emptySlot === -1) return false;

  for (let s = emptySlot; s !== targetSlot; s -= step) {
    map[String(s)] = map[String(s - step)];
  }
  delete map[String(targetSlot)];
  tileDrag.placeholderSlot = targetSlot;
  return true;
}

window.addEventListener('pointermove', (e) => {
  if (!tileDrag.tracking || e.pointerId !== tileDrag.pointerId) return;

  if (!tileDrag.active) {
    const dist = Math.hypot(e.clientX - tileDrag.startX, e.clientY - tileDrag.startY);
    if (dist < 4) return;

    const liveMap = getActiveButtonsMap();
    const draggedBtn = liveMap[String(tileDrag.srcSlot)];
    if (!draggedBtn) {
      resetTileDragState();
      return;
    }

    tileDrag.active = true;
    tileDrag.draggedBtn = draggedBtn;
    tileDrag.workingMap = { ...liveMap };
    delete tileDrag.workingMap[String(tileDrag.srcSlot)];
    tileDrag.placeholderSlot = tileDrag.srcSlot;

    const rect = tileDrag.srcEl.getBoundingClientRect();
    const ghost = tileDrag.srcEl.cloneNode(true);
    ghost.className = 'deck-key drag-ghost';
    ghost.style.position = 'fixed';
    ghost.style.top = '0px';
    ghost.style.left = '0px';
    ghost.style.margin = '0';
    ghost.style.zIndex = '9500';
    ghost.style.pointerEvents = 'none';
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.setProperty('--key-bg', draggedBtn.color || '#18181b');
    ghost.style.setProperty('--key-fg', draggedBtn.text_color || '#ffffff');
    const initX = e.clientX - tileDrag.offsetX;
    const initY = e.clientY - tileDrag.offsetY;
    ghost.style.transform = `translate3d(${initX}px, ${initY}px, 0) scale(1.07)`;
    document.body.appendChild(ghost);
    tileDrag.ghostEl = ghost;
    document.body.style.cursor = 'grabbing';

    renderPreview();
  }

  e.preventDefault();
  const gx = e.clientX - tileDrag.offsetX;
  const gy = e.clientY - tileDrag.offsetY;
  tileDrag.ghostEl.style.transform = `translate3d(${gx}px, ${gy}px, 0) scale(1.07)`;

  clearTileDragHighlights();
  const under = document.elementsFromPoint(e.clientX, e.clientY);

  const slotTarget = under.find(
    (node) =>
      node.classList?.contains('deck-key') &&
      node.closest('#previewGrid') &&
      node.dataset.slot !== undefined
  );
  if (slotTarget) {
    const targetSlot = Number(slotTarget.dataset.slot);
    if (shiftPlaceholderTo(targetSlot)) {
      renderPreviewWithFlip();
    }
    return;
  }

  // Also allow dragging a tile onto a Page tab in the sidebar to move it to that page
  if (state.folderStack.length === 0) {
    const pageTarget = under.find((node) => node.matches?.('#pageList .list-item[data-page-idx]'));
    if (pageTarget && Number(pageTarget.dataset.pageIdx) !== state.pageIndex) {
      pageTarget.classList.add('drag-over');
      tileDrag.hoverPageEl = pageTarget;
    }
  }
});

window.addEventListener('pointerup', (e) => {
  if (!tileDrag.tracking || e.pointerId !== tileDrag.pointerId) return;

  if (!tileDrag.active) {
    resetTileDragState();
    return;
  }

  const hoverPageEl = tileDrag.hoverPageEl;
  const draggedBtn = tileDrag.draggedBtn;
  const targetSlot = tileDrag.placeholderSlot;
  const workingMap = tileDrag.workingMap;
  const ghostEl = tileDrag.ghostEl;
  const srcSlot = tileDrag.srcSlot;

  state.suppressClickUntil = performance.now() + 200;

  // Dropped onto a Page tab in the sidebar
  if (hoverPageEl && state.folderStack.length === 0 && draggedBtn) {
    const targetPageIdx = Number(hoverPageEl.dataset.pageIdx);
    const prof = getProfile();
    const targetPage = prof?.pages?.[targetPageIdx];
    const liveMap = getActiveButtonsMap();
    resetTileDragState();
    if (targetPage) {
      targetPage.buttons = targetPage.buttons || {};
      const totalSlots = (prof.cols || 5) * (prof.rows || 3);
      let freeSlot = -1;
      for (let s = 0; s < totalSlots; s++) {
        if (!targetPage.buttons[String(s)]) {
          freeSlot = s;
          break;
        }
      }
      if (freeSlot === -1) {
        renderPreview();
        showToast(`${targetPage.name || `Page ${targetPageIdx + 1}`} is full`, true);
      } else {
        targetPage.buttons[String(freeSlot)] = draggedBtn;
        delete liveMap[String(srcSlot)];
        state.selectedSlot = null;
        renderAll();
        saveConfig(true);
        showToast(`Moved "${draggedBtn.label || 'Tile'}" to ${targetPage.name || `Page ${targetPageIdx + 1}`}`);
      }
    }
    return;
  }

  // Commit the live-reflowed grid back to the active buttons map
  const liveMap = getActiveButtonsMap();
  Object.keys(liveMap).forEach((k) => delete liveMap[k]);
  Object.entries(workingMap || {}).forEach(([k, v]) => {
    if (v) liveMap[k] = v;
  });
  if (draggedBtn) {
    liveMap[String(targetSlot)] = draggedBtn;
  }

  // Smooth iOS settle animation into the target slot
  const targetEl = els.previewGrid.querySelector(`.deck-key[data-slot="${targetSlot}"]`);
  const targetRect = targetEl?.getBoundingClientRect();

  tileDrag.tracking = false;
  tileDrag.active = false;
  tileDrag.settling = true;
  document.body.style.cursor = '';

  const finishDrop = () => {
    resetTileDragState();
    state.selectedSlot = targetSlot;
    renderPreview();
    renderInspector();
    if (targetSlot !== srcSlot) {
      saveConfig(true);
    }
  };

  if (ghostEl && targetRect) {
    els.previewGrid.classList.remove('rearranging');
    ghostEl.classList.add('settling');
    ghostEl.style.transform = `translate3d(${targetRect.left}px, ${targetRect.top}px, 0) scale(1)`;
    setTimeout(finishDrop, 185);
  } else {
    finishDrop();
  }
});

window.addEventListener('pointercancel', (e) => {
  if (tileDrag.tracking && e.pointerId === tileDrag.pointerId) {
    resetTileDragState();
    renderPreview();
  }
});

// ---------- Desktop Context Menu & Inline Rename ----------

function closeContextMenu() {
  els.contextMenu.classList.add('hidden');
  els.contextMenu.innerHTML = '';
}

function openContextMenu(x, y, items) {
  closeContextMenu();
  const frag = document.createDocumentFragment();

  items.forEach((item) => {
    if (item.separator) {
      const sep = document.createElement('div');
      sep.className = 'context-menu-sep';
      frag.appendChild(sep);
      return;
    }
    if (item.header) {
      const hdr = document.createElement('div');
      hdr.className = 'context-menu-header';
      hdr.textContent = item.header;
      frag.appendChild(hdr);
      return;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `context-menu-item${item.danger ? ' danger' : ''}`;
    btn.role = 'menuitem';
    btn.disabled = Boolean(item.disabled);
    btn.innerHTML = `<span>${escapeHtml(item.label)}</span>`;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeContextMenu();
      if (!item.disabled && item.onClick) item.onClick();
    });
    frag.appendChild(btn);
  });

  els.contextMenu.appendChild(frag);
  els.contextMenu.classList.remove('hidden');

  // Position within viewport bounds
  const menuRect = els.contextMenu.getBoundingClientRect();
  const maxX = Math.max(8, window.innerWidth - menuRect.width - 8);
  const maxY = Math.max(8, window.innerHeight - menuRect.height - 8);
  els.contextMenu.style.left = `${Math.min(x, maxX)}px`;
  els.contextMenu.style.top = `${Math.min(y, maxY)}px`;
}

document.addEventListener('pointerdown', (e) => {
  if (!els.contextMenu.classList.contains('hidden') && !els.contextMenu.contains(e.target)) {
    closeContextMenu();
  }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeContextMenu();
});
window.addEventListener('blur', closeContextMenu);
window.addEventListener('resize', closeContextMenu);

function startInlineRename(itemEl, currentName, onCommit) {
  const labelSpan = itemEl?.querySelector('.item-label');
  if (!labelSpan) return;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'inline-rename-input';
  input.value = currentName || '';

  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const trimmed = input.value.trim();
    if (save && trimmed && trimmed !== currentName) {
      onCommit(trimmed);
    } else {
      renderAll();
    }
  };

  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));

  labelSpan.replaceWith(input);
  input.focus();
  input.select();
}

function renamePageAt(idx) {
  const prof = getProfile();
  const page = prof?.pages?.[idx];
  if (!page) return;
  const itemEl = els.pageList.querySelector(`[data-page-idx="${idx}"]`);
  startInlineRename(itemEl, page.name || `Page ${idx + 1}`, (newName) => {
    page.name = newName;
    renderAll();
    saveConfig(true);
    showToast(`Renamed page to "${newName}"`);
  });
}

function renameProfileById(profId) {
  const prof = state.config.profiles.find((p) => p.id === profId);
  if (!prof) return;
  const itemEl = els.profileList.querySelector(`[data-profile-id="${CSS.escape(profId)}"]`);
  startInlineRename(itemEl, prof.name || 'Profile', (newName) => {
    prof.name = newName;
    renderAll();
    saveConfig(true);
    showToast(`Renamed profile to "${newName}"`);
  });
}

// Double-click to rename Page & Profile tabs
els.pageList.addEventListener('dblclick', (e) => {
  if (e.target.closest('.inline-rename-input') || e.target.closest('[data-del-page]')) return;
  const item = e.target.closest('[data-page-idx]');
  if (!item) return;
  renamePageAt(Number(item.dataset.pageIdx));
});

els.profileList.addEventListener('dblclick', (e) => {
  if (e.target.closest('.inline-rename-input')) return;
  const item = e.target.closest('[data-profile-id]');
  if (!item) return;
  renameProfileById(item.dataset.profileId);
});

// Right-click context menu on Page tabs
els.pageList.addEventListener('contextmenu', (e) => {
  const item = e.target.closest('[data-page-idx]');
  if (!item) return;
  e.preventDefault();

  const idx = Number(item.dataset.pageIdx);
  const prof = getProfile();
  const page = prof?.pages?.[idx];
  if (!page) return;

  openContextMenu(e.clientX, e.clientY, [
    { header: page.name || `Page ${idx + 1}` },
    {
      label: 'Rename Page',
      onClick: () => renamePageAt(idx),
    },
    {
      label: 'Duplicate Page',
      onClick: () => {
        const copy = deepClonePage(page, `${page.name || `Page ${idx + 1}`} Copy`);
        prof.pages.splice(idx + 1, 0, copy);
        state.pageIndex = idx + 1;
        state.folderStack = [];
        state.selectedSlot = null;
        renderAll();
        saveConfig(true);
        showToast(`Duplicated "${page.name || `Page ${idx + 1}`}"`);
      },
    },
    { separator: true },
    {
      label: 'Move Up',
      disabled: idx <= 0,
      onClick: () => {
        const [moved] = prof.pages.splice(idx, 1);
        prof.pages.splice(idx - 1, 0, moved);
        if (state.pageIndex === idx) state.pageIndex = idx - 1;
        else if (state.pageIndex === idx - 1) state.pageIndex = idx;
        renderAll();
        saveConfig(true);
      },
    },
    {
      label: 'Move Down',
      disabled: idx >= prof.pages.length - 1,
      onClick: () => {
        const [moved] = prof.pages.splice(idx, 1);
        prof.pages.splice(idx + 1, 0, moved);
        if (state.pageIndex === idx) state.pageIndex = idx + 1;
        else if (state.pageIndex === idx + 1) state.pageIndex = idx;
        renderAll();
        saveConfig(true);
      },
    },
    { separator: true },
    {
      label: 'Clear All Tiles',
      danger: true,
      onClick: () => {
        page.buttons = {};
        if (state.pageIndex === idx) state.selectedSlot = null;
        renderAll();
        saveConfig(true);
        showToast(`Cleared tiles on "${page.name || `Page ${idx + 1}`}"`);
      },
    },
    {
      label: 'Delete Page',
      danger: true,
      disabled: prof.pages.length <= 1,
      onClick: () => {
        if (prof.pages.length <= 1) return;
        const removed = prof.pages.splice(idx, 1)[0];
        state.pageIndex = Math.max(0, Math.min(state.pageIndex, prof.pages.length - 1));
        state.folderStack = [];
        state.selectedSlot = null;
        renderAll();
        saveConfig(true);
        showToast(`Deleted "${removed?.name || 'Page'}"`);
      },
    },
  ]);
});

// Right-click context menu on Profile tabs
els.profileList.addEventListener('contextmenu', (e) => {
  const item = e.target.closest('[data-profile-id]');
  if (!item) return;
  e.preventDefault();

  const profId = item.dataset.profileId;
  const idx = state.config.profiles.findIndex((p) => p.id === profId);
  const prof = state.config.profiles[idx];
  if (!prof) return;

  const isDefault = state.config.settings?.default_profile_id === profId;

  openContextMenu(e.clientX, e.clientY, [
    { header: prof.name || 'Profile' },
    {
      label: 'Rename Profile',
      onClick: () => renameProfileById(profId),
    },
    {
      label: 'Duplicate Profile',
      onClick: () => {
        const copy = deepCloneProfile(prof, `${prof.name || 'Profile'} Copy`);
        state.config.profiles.splice(idx + 1, 0, copy);
        state.profileId = copy.id;
        state.pageIndex = 0;
        state.folderStack = [];
        state.selectedSlot = null;
        renderAll();
        saveConfig(true);
        showToast(`Duplicated "${prof.name}"`);
      },
    },
    {
      label: isDefault ? 'Default Profile ✓' : 'Set as Default Profile',
      disabled: isDefault,
      onClick: () => {
        state.config.settings = state.config.settings || {};
        state.config.settings.default_profile_id = profId;
        renderSidebar();
        saveConfig(true);
        showToast(`"${prof.name}" set as default profile`);
      },
    },
    { separator: true },
    {
      label: 'Move Up',
      disabled: idx <= 0,
      onClick: () => {
        const [moved] = state.config.profiles.splice(idx, 1);
        state.config.profiles.splice(idx - 1, 0, moved);
        renderSidebar();
        saveConfig(true);
      },
    },
    {
      label: 'Move Down',
      disabled: idx >= state.config.profiles.length - 1,
      onClick: () => {
        const [moved] = state.config.profiles.splice(idx, 1);
        state.config.profiles.splice(idx + 1, 0, moved);
        renderSidebar();
        saveConfig(true);
      },
    },
    { separator: true },
    {
      label: 'Delete Profile',
      danger: true,
      disabled: state.config.profiles.length <= 1,
      onClick: () => {
        if (state.config.profiles.length <= 1) return;
        state.config.profiles.splice(idx, 1);
        if (state.profileId === profId) {
          state.profileId = state.config.profiles[0].id;
          state.pageIndex = 0;
          state.folderStack = [];
          state.selectedSlot = null;
        }
        renderAll();
        saveConfig(true);
        showToast(`Deleted "${prof.name}"`);
      },
    },
  ]);
});

// Right-click context menu on Grid Tiles / Empty Slots
els.previewGrid.addEventListener('contextmenu', (e) => {
  const keyEl = e.target.closest('.deck-key[data-slot]');
  if (!keyEl) return;
  e.preventDefault();

  const slot = Number(keyEl.dataset.slot);
  const map = getActiveButtonsMap();
  const btn = map[String(slot)];

  if (!btn) {
    openContextMenu(e.clientX, e.clientY, [
      { header: `Slot #${slot + 1} (Empty)` },
      {
        label: 'Create New Button',
        onClick: () => {
          map[String(slot)] = createEmptyButton();
          state.selectedSlot = slot;
          renderPreview();
          renderInspector();
          saveConfig(true);
        },
      },
      {
        label: 'Paste Tile',
        disabled: !state.clipboardButton,
        onClick: () => {
          if (!state.clipboardButton) return;
          map[String(slot)] = deepCloneButton(state.clipboardButton);
          state.selectedSlot = slot;
          renderPreview();
          renderInspector();
          saveConfig(true);
          showToast('Tile pasted');
        },
      },
    ]);
    return;
  }

  const prof = getProfile();
  const totalSlots = (prof.cols || 5) * (prof.rows || 3);
  const startSlot = state.folderStack.length > 0 ? 1 : 0;
  let nextEmptySlot = -1;
  for (let s = startSlot; s < totalSlots; s++) {
    if (!map[String(s)]) {
      nextEmptySlot = s;
      break;
    }
  }

  const menuItems = [
    { header: btn.label || `Slot #${slot + 1}` },
    {
      label: 'Edit Tile',
      onClick: () => {
        state.selectedSlot = slot;
        renderPreview();
        renderInspector();
      },
    },
    {
      label: 'Rename Label',
      onClick: () => {
        state.selectedSlot = slot;
        renderPreview();
        renderInspector();
        const labelInput = document.getElementById('btnLabelInput');
        if (labelInput) {
          labelInput.focus();
          labelInput.select();
        }
      },
    },
  ];

  if (btn.type === 'folder') {
    menuItems.push({
      label: 'Open Folder',
      onClick: () => openSelectedFolder(slot, btn),
    });
  } else {
    menuItems.push({
      label: 'Test Action on Windows',
      onClick: async () => {
        try {
          const resp = await fetch('/api/actions/test', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-GlassDeck-Request': '1',
            },
            body: JSON.stringify({ button: btn }),
          });
          const res = await resp.json();
          showToast(res.ok === false ? res.error || 'Action failed' : 'Action executed on Windows', res.ok === false);
        } catch {
          showToast('Failed to test action', true);
        }
      },
    });
  }

  menuItems.push(
    { separator: true },
    {
      label: 'Copy Tile',
      onClick: () => {
        state.clipboardButton = deepCloneButton(btn);
        showToast(`Copied "${btn.label || 'Tile'}"`);
      },
    },
    {
      label: 'Duplicate Tile',
      disabled: nextEmptySlot === -1,
      onClick: () => {
        if (nextEmptySlot === -1) return;
        map[String(nextEmptySlot)] = deepCloneButton(btn);
        state.selectedSlot = nextEmptySlot;
        renderPreview();
        renderInspector();
        saveConfig(true);
        showToast('Tile duplicated');
      },
    },
    {
      label: 'Paste Over Tile',
      disabled: !state.clipboardButton,
      onClick: () => {
        if (!state.clipboardButton) return;
        map[String(slot)] = deepCloneButton(state.clipboardButton);
        state.selectedSlot = slot;
        renderPreview();
        renderInspector();
        saveConfig(true);
        showToast('Tile pasted');
      },
    },
    { separator: true },
    {
      label: 'Delete Tile',
      danger: true,
      onClick: () => {
        delete map[String(slot)];
        if (state.selectedSlot === slot) state.selectedSlot = null;
        renderPreview();
        renderInspector();
        saveConfig(true);
        showToast('Tile deleted');
      },
    }
  );

  openContextMenu(e.clientX, e.clientY, menuItems);
});

loadInitialData();
