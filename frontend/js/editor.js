import { SVG_ICONS, EMOJI_PRESETS, COLOR_PRESETS, renderIconHTML, isSafeImageUrl, escapeHtml } from './icons.js?v=8';
import { PRESET_PROFILES, AI_PROFILE_PROMPT, buildAiProfilePrompt } from './presets.js?v=16';

// Ensure the Desktop Editor is never intercepted by a stale PWA Service Worker
if ('serviceWorker' in navigator && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((r) => r.unregister());
  }).catch(() => {});
  if ('caches' in window) {
    caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
  }
}

const VALID_THEMES = ['light', 'dark'];

function normalizeTheme(themeName) {
  if (themeName === 'light' || themeName === 'frosted-light') return 'light';
  if (themeName === 'dark' || themeName === 'obsidian' || themeName === 'liquid-glass') return 'dark';
  return 'light';
}

function applyUiTheme(themeName) {
  const t = normalizeTheme(themeName);
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('tactil_ui_theme', t); } catch {}
  const switcher = document.getElementById('themeSwitcher');
  if (switcher) {
    switcher.querySelectorAll('[data-ui-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.uiTheme === t);
    });
  }
}

try {
  applyUiTheme(localStorage.getItem('tactil_ui_theme') || 'light');
} catch {
  applyUiTheme('light');
}

const state = {
  config: null,
  profileId: null,
  pageIndex: 0,
  folderStack: [], // array of { slot, folder }
  selectedSlot: null,
  selectedSlots: new Set(), // multi-select for Bulk Edit
  portraitPreview: false,
  audioDevices: [],
  audioSessions: [],
  soundClips: [],
  soundDevices: [],
  plugins: [],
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
  appVersionPill: document.getElementById('appVersionPill'),
  clientCountPill: document.getElementById('clientCountPill'),
  themeSwitcher: document.getElementById('themeSwitcher'),
  autoSwitchToggle: document.getElementById('autoSwitchToggle'),
  cmdPaletteBtn: document.getElementById('cmdPaletteBtn'),
  toolsMenuBtn: document.getElementById('toolsMenuBtn'),
  toolsMenuPopover: document.getElementById('toolsMenuPopover'),
  studioModalBtn: document.getElementById('studioModalBtn'),
  pluginsModalBtn: document.getElementById('pluginsModalBtn'),
  pluginsModal: document.getElementById('pluginsModal'),
  closePluginsModalBtn: document.getElementById('closePluginsModalBtn'),
  rescanPluginsBtn: document.getElementById('rescanPluginsBtn'),
  pluginList: document.getElementById('pluginList'),
  hostNameInput: document.getElementById('hostNameInput'),
  hostUrlInput: document.getElementById('hostUrlInput'),
  hostColorInput: document.getElementById('hostColorInput'),
  addHostBtn: document.getElementById('addHostBtn'),
  hostList: document.getElementById('hostList'),
  studioModal: document.getElementById('studioModal'),
  closeStudioModalBtn: document.getElementById('closeStudioModalBtn'),
  addTemplateBtn: document.getElementById('addTemplateBtn'),
  templateList: document.getElementById('templateList'),
  globalDockEnabledInput: document.getElementById('globalDockEnabledInput'),
  globalDockExcludeList: document.getElementById('globalDockExcludeList'),
  historyModalBtn: document.getElementById('historyModalBtn'),
  historyModal: document.getElementById('historyModal'),
  closeHistoryModalBtn: document.getElementById('closeHistoryModalBtn'),
  snapshotLabelInput: document.getElementById('snapshotLabelInput'),
  createSnapshotBtn: document.getElementById('createSnapshotBtn'),
  exportDiagnosticsBtn: document.getElementById('exportDiagnosticsBtn'),
  snapshotList: document.getElementById('snapshotList'),
  snapshotDiffBox: document.getElementById('snapshotDiffBox'),
  cmdPaletteModal: document.getElementById('cmdPaletteModal'),
  cmdPaletteInput: document.getElementById('cmdPaletteInput'),
  cmdPaletteList: document.getElementById('cmdPaletteList'),
  vaultModalBtn: document.getElementById('vaultModalBtn'),
  vaultModal: document.getElementById('vaultModal'),
  closeVaultModalBtn: document.getElementById('closeVaultModalBtn'),
  vaultKeyInput: document.getElementById('vaultKeyInput'),
  vaultValInput: document.getElementById('vaultValInput'),
  vaultAddBtn: document.getElementById('vaultAddBtn'),
  vaultKeyList: document.getElementById('vaultKeyList'),
  undoBtn: document.getElementById('undoBtn'),
  redoBtn: document.getElementById('redoBtn'),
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
  importModal: document.getElementById('importModal'),
  closeImportModalBtn: document.getElementById('closeImportModalBtn'),
  importSummaryBox: document.getElementById('importSummaryBox'),
  importSecurityWarn: document.getElementById('importSecurityWarn'),
  importMergeBtn: document.getElementById('importMergeBtn'),
  importReplaceBtn: document.getElementById('importReplaceBtn'),
  exportBtn: document.getElementById('exportBtn'),
  saveBtn: document.getElementById('saveBtn'),
  profileList: document.getElementById('profileList'),
  presetModalBtn: document.getElementById('presetModalBtn'),
  presetModal: document.getElementById('presetModal'),
  copyAiPromptBtn: document.getElementById('copyAiPromptBtn'),
  toolsAiPromptBtn: document.getElementById('toolsAiPromptBtn'),
  aiPromptModal: document.getElementById('aiPromptModal'),
  closeAiPromptModalBtn: document.getElementById('closeAiPromptModalBtn'),
  cancelAiPromptBtn: document.getElementById('cancelAiPromptBtn'),
  aiPromptAppInput: document.getElementById('aiPromptAppInput'),
  aiPromptGridInput: document.getElementById('aiPromptGridInput'),
  aiPromptPagesInput: document.getElementById('aiPromptPagesInput'),
  aiPromptGridChips: document.getElementById('aiPromptGridChips'),
  aiPromptDetailsInput: document.getElementById('aiPromptDetailsInput'),
  aiPromptPreview: document.getElementById('aiPromptPreview'),
  copyBuiltAiPromptBtn: document.getElementById('copyBuiltAiPromptBtn'),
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

    const [info, audioData, sessData, soundsData, obsData, uploadsData, pluginsData] = await Promise.all([
      safeJson('/api/info'),
      safeJson('/api/system/audio-devices'),
      safeJson('/api/system/audio-sessions'),
      safeJson('/api/soundboard/clips'),
      safeJson('/api/obs/state'),
      safeJson('/api/icons/uploads'),
      safeJson('/api/plugins'),
    ]);

    state.audioDevices = audioData.devices || [];
    state.audioSessions = sessData.sessions || [];
    state.soundClips = soundsData.clips || [];
    state.soundDevices = soundsData.devices || [];
    state.obsState = obsData.obs || state.obsState;
    state.uploadedIcons = uploadsData.icons || [];
    state.plugins = pluginsData.plugins || [];

    if (els.appVersionPill && info.version) {
      els.appVersionPill.textContent = `v${info.version}`;
    }
    els.clientCountPill.textContent = `${info.connected_clients || 0} connected`;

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
    els.clientCountPill.textContent = `${n} connected`;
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
        'X-Tactil-Request': '1',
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
  const isCompact = cols >= 7 || rows >= 5;
  els.ipadFrame.classList.toggle('scrollable', isDense);
  els.previewGrid.classList.toggle('dense-scroll', isDense);
  els.previewGrid.classList.toggle('compact-tiles', isCompact);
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
    const isBulk = !isRearranging && state.selectedSlots.has(i);
    el.className = `deck-key ${btn ? '' : 'empty'} ${!isRearranging && state.selectedSlot === i && !isBulk ? 'selected' : ''} ${isBulk ? 'bulk-selected' : ''}`;
    el.dataset.slot = String(i);
    if (btn) el.dataset.btnId = btn.id;

    if (btn) {
      const resolved = resolveButtonWithTemplate(btn);
      el.style.setProperty('--key-bg', resolved.color || '#18181b');
      el.style.setProperty('--key-fg', resolved.text_color || '#ffffff');
      const colSpan = Math.max(1, Math.min(cols, Number(btn.col_span) || 1));
      const rowSpan = Math.max(1, Math.min(rows, Number(btn.row_span) || 1));
      if (colSpan > 1) el.style.gridColumn = `span ${colSpan}`;
      if (rowSpan > 1) el.style.gridRow = `span ${rowSpan}`;
      if (resolved.icon_fit === 'cover' && btn.icon?.type === 'image' && btn.icon?.value) {
        el.classList.add('icon-cover');
      }
      const tplBadge = btn.template_id ? '<span class="tpl-badge" title="Inherits Key Template">T</span>' : '';
      const badge = btn.type === 'folder' ? '<span class="folder-badge"></span>' : btn.type === 'toggle' ? '<span class="toggle-dot"></span>' : '';
      el.innerHTML = `
        ${tplBadge}
        ${badge}
        ${btn.icon?.value ? `<div class="btn-icon-wrap">${renderIconHTML(btn.icon)}</div>` : ''}
        ${btn.label ? `<div class="btn-label">${escapeHtml(btn.label)}</div>` : ''}
      `;
    }

    el.addEventListener('click', (ev) => {
      if (performance.now() < state.suppressClickUntil) return;
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
        if (!buttons[String(i)]) return;
        if (state.selectedSlots.size === 0 && state.selectedSlot !== null && buttons[String(state.selectedSlot)]) {
          state.selectedSlots.add(state.selectedSlot);
        }
        if (state.selectedSlots.has(i)) state.selectedSlots.delete(i);
        else state.selectedSlots.add(i);
        renderPreview();
        renderInspector();
        return;
      }
      state.selectedSlots.clear();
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

function renderBulkInspector() {
  const slots = Array.from(state.selectedSlots).sort((a, b) => a - b);
  const map = getActiveButtonsMap();
  const templates = state.config?.templates || [];
  els.testActionBtn.disabled = true;
  els.clearSlotBtn.disabled = true;
  els.inspectorTitle.textContent = `Bulk Edit (${slots.length} Tiles)`;
  els.inspectorBody.innerHTML = `
    <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
      Editing <strong>${slots.length}</strong> selected tiles at once. Click any tile without Shift/Ctrl to exit Bulk Edit.
    </p>
    <div class="field">
      <label>Apply Key Template</label>
      <div class="row">
        <select id="bulkTplSelect">
          <option value="">Choose template…</option>
          <option value="__none__">Detach Template (None)</option>
          ${templates.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('')}
        </select>
        <button class="btn sm primary" id="bulkApplyTplBtn" type="button" style="flex:0 0 auto;">Apply</button>
      </div>
    </div>
    <div class="field">
      <label>Set Background Color</label>
      <div class="row">
        <input type="color" id="bulkColorInput" value="#1e293b" style="padding:2px;height:32px;flex:0 0 56px;" />
        <button class="btn sm" id="bulkApplyColorBtn" type="button">Apply Color</button>
      </div>
    </div>
    <div class="field">
      <label>Set Text Color</label>
      <div class="row">
        <input type="color" id="bulkTextColorInput" value="#ffffff" style="padding:2px;height:32px;flex:0 0 56px;" />
        <button class="btn sm" id="bulkApplyTextColorBtn" type="button">Apply Text</button>
      </div>
    </div>
    <div class="row">
      <button class="btn sm" id="bulkClearSelectionBtn" type="button">Deselect All</button>
      <button class="btn sm danger" id="bulkDeleteBtn" type="button">Delete ${slots.length} Tiles</button>
    </div>
  `;

  document.getElementById('bulkApplyTplBtn').addEventListener('click', () => {
    const tid = document.getElementById('bulkTplSelect').value;
    if (!tid) return;
    pushUndoState();
    slots.forEach((s) => {
      const b = map[String(s)];
      if (!b) return;
      if (tid === '__none__') {
        delete b.template_id;
      } else {
        b.template_id = tid;
        delete b.color;
        delete b.active_color;
        delete b.text_color;
      }
    });
    renderPreview();
    saveConfig(true);
    showToast(`Updated template on ${slots.length} tiles`);
  });

  document.getElementById('bulkApplyColorBtn').addEventListener('click', () => {
    const color = document.getElementById('bulkColorInput').value;
    pushUndoState();
    slots.forEach((s) => {
      if (map[String(s)]) map[String(s)].color = color;
    });
    renderPreview();
    saveConfig(true);
    showToast(`Applied color to ${slots.length} tiles`);
  });

  document.getElementById('bulkApplyTextColorBtn').addEventListener('click', () => {
    const color = document.getElementById('bulkTextColorInput').value;
    pushUndoState();
    slots.forEach((s) => {
      if (map[String(s)]) map[String(s)].text_color = color;
    });
    renderPreview();
    saveConfig(true);
    showToast(`Applied text color to ${slots.length} tiles`);
  });

  document.getElementById('bulkClearSelectionBtn').addEventListener('click', () => {
    state.selectedSlots.clear();
    renderPreview();
    renderInspector();
  });

  document.getElementById('bulkDeleteBtn').addEventListener('click', () => {
    pushUndoState();
    slots.forEach((s) => delete map[String(s)]);
    state.selectedSlots.clear();
    state.selectedSlot = null;
    renderPreview();
    renderInspector();
    saveConfig(true);
    showToast(`Deleted ${slots.length} tiles`);
  });
}

// ---------- Inspector ----------

function renderInspector() {
  stopHotkeyRecording();
  if (state.selectedSlots.size > 1) {
    renderBulkInspector();
    return;
  }
  const btn = getSelectedButton();
  els.testActionBtn.disabled = !btn || btn.type === 'folder';
  els.clearSlotBtn.disabled = !btn;

  if (!btn) {
    els.inspectorTitle.textContent = 'Select a Slot';
    els.inspectorBody.innerHTML = `
      <p style="color: var(--text-muted); font-size: 13px;">
        Click any slot on the device preview to create or edit a button. Hold <strong>Shift</strong> or <strong>Ctrl</strong> while clicking tiles to Bulk Edit.
      </p>`;
    return;
  }

  els.inspectorTitle.textContent = `Slot #${state.selectedSlot + 1}`;
  const isToggle = btn.type === 'toggle';
  const isFolder = btn.type === 'folder';
  const isWidget = btn.type === 'widget';
  const isTimer = btn.type === 'timer';
  const isWorkflow = btn.type === 'workflow';
  const templates = state.config?.templates || [];
  const linkedTpl = btn.template_id ? templates.find((t) => t.id === btn.template_id) : null;
  const hasStyleOverride = Boolean(linkedTpl && (btn.color || btn.active_color || btn.text_color));

  els.inspectorBody.innerHTML = `
    <div class="field">
      <label>Button Mode</label>
      <select id="btnModeSelect">
        <option value="action" ${btn.type === 'action' ? 'selected' : ''}>Standard Action</option>
        <option value="toggle" ${isToggle ? 'selected' : ''}>Toggle (2-State)</option>
        <option value="workflow" ${isWorkflow ? 'selected' : ''}>Workflow (DAG Flow &amp; Logic)</option>
        <option value="encoder" ${btn.type === 'encoder' ? 'selected' : ''}>Rotary Encoder / Dial (− / Press / +)</option>
        <option value="widget" ${isWidget ? 'selected' : ''}>Live Monitor / Now Playing Tile</option>
        <option value="timer" ${isTimer ? 'selected' : ''}>Countdown / Pomodoro Timer</option>
        <option value="folder" ${isFolder ? 'selected' : ''}>Folder (Nested Grid)</option>
      </select>
    </div>

    <div class="field">
      <div class="row" style="justify-content:space-between;">
        <label style="flex:0 0 auto;">Key Template ${hasStyleOverride ? '<span style="color:#38bdf8;">• Overridden</span>' : ''}</label>
        ${hasStyleOverride ? '<button type="button" class="btn sm" id="resetTemplateOverridesBtn" style="flex:0 0 auto;padding:2px 8px;">Reset to Template</button>' : ''}
      </div>
      <select id="btnTemplateSelect">
        <option value="">None (Standalone Style)</option>
        ${templates.map((t) => `<option value="${escapeHtml(t.id)}" ${btn.template_id === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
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
    if (btn.type === 'encoder') {
    btn.step_up_action = btn.step_up_action || { type: 'volume', mode: 'up', step: 4 };
    btn.step_down_action = btn.step_down_action || { type: 'volume', mode: 'down', step: 4 };
    btn.press_action = btn.press_action || { type: 'volume', mode: 'toggle_mute' };
    sec.innerHTML = `
      <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
        Maps to rotary detents on hardware dials and degrades cleanly into a <strong>− / Tap / +</strong> split tile on touch screens.
      </p>
      <div id="encUpMount" class="panel-section"></div>
      <div class="divider"></div>
      <div id="encDownMount" class="panel-section"></div>
      <div class="divider"></div>
      <div id="encPressMount" class="panel-section"></div>
    `;
    renderSingleActionEditor(document.getElementById('encUpMount'), btn.step_up_action, 'Clockwise / + Action', (u) => { btn.step_up_action = u; });
    renderSingleActionEditor(document.getElementById('encDownMount'), btn.step_down_action, 'Counter-Clockwise / − Action', (u) => { btn.step_down_action = u; });
    renderSingleActionEditor(document.getElementById('encPressMount'), btn.press_action, 'Center Press Action', (u) => { btn.press_action = u; });
    return;
  }

  if (btn.type === 'folder') {
      btn.folder = btn.folder || { name: btn.label || 'Folder', buttons: {} };
    } else if (btn.type === 'widget') {
      btn.widget_kind = btn.widget_kind || 'cpu';
    } else if (btn.type === 'timer') {
      btn.duration_sec = btn.duration_sec || 1500;
    } else if (btn.type === 'encoder') {
      btn.step_up_action = btn.step_up_action || { type: 'volume', mode: 'up', step: 4 };
      btn.step_down_action = btn.step_down_action || { type: 'volume', mode: 'down', step: 4 };
      btn.press_action = btn.press_action || { type: 'volume', mode: 'toggle_mute' };
    } else if (btn.type === 'workflow') {
      btn.workflow = btn.workflow || {
        timeout_ms: 15000,
        error_policy: 'continue_with_warning',
        entry: 'n1',
        nodes: {
          n1: { kind: 'condition', expr: { op: 'eq', left: '{{state.obs.connected}}', right: true }, then: 'n2', else: 'n3' },
          n2: { kind: 'action', action: { type: 'obs', mode: 'toggle_record' }, next: null },
          n3: { kind: 'delay', delay_ms: 250, next: null },
        },
      };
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

  const tplSelect = document.getElementById('btnTemplateSelect');
  if (tplSelect) {
    tplSelect.addEventListener('change', (e) => {
      pushUndoState();
      const val = e.target.value;
      if (!val) {
        delete btn.template_id;
      } else {
        btn.template_id = val;
        delete btn.color;
        delete btn.active_color;
        delete btn.text_color;
      }
      renderPreview();
      renderInspector();
    });
  }

  const resetTplBtn = document.getElementById('resetTemplateOverridesBtn');
  if (resetTplBtn) {
    resetTplBtn.addEventListener('click', () => {
      pushUndoState();
      delete btn.color;
      delete btn.active_color;
      delete btn.text_color;
      delete btn.icon_fit;
      renderPreview();
      renderInspector();
      showToast('Reset tile style to template defaults');
    });
  }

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
            'X-Tactil-Request': '1',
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
            headers: { 'X-Tactil-Request': '1' },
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
          headers: { 'X-Tactil-Request': '1' },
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
  if (btn.type === 'workflow') {
    btn.workflow = btn.workflow || {
      timeout_ms: 15000,
      error_policy: 'continue_with_warning',
      entry: 'n1',
      nodes: {
        n1: { kind: 'condition', expr: { op: 'eq', left: '{{state.obs.connected}}', right: true }, then: 'n2', else: 'n3' },
        n2: { kind: 'action', action: { type: 'obs', mode: 'toggle_record' }, next: null },
        n3: { kind: 'delay', delay_ms: 250, next: null },
      },
    };
    const wf = btn.workflow;
    const nodeIds = Object.keys(wf.nodes || {});
    const traceMap = btn._lastWfTrace || {};

    const nodeOptions = (selected) =>
      `<option value="">(End)</option>` +
      nodeIds.map((nid) => `<option value="${escapeHtml(nid)}" ${selected === nid ? 'selected' : ''}>${escapeHtml(nid)}</option>`).join('');

    sec.innerHTML = `
      <div class="section-header">
        <span>DAG Workflow (${nodeIds.length} nodes)</span>
        <div class="row" style="flex:0 0 auto;gap:4px;">
          <button type="button" class="btn sm primary" id="wfDryRunBtn" title="Evaluate all branches without firing side effects">Dry-Run Debug</button>
          <button type="button" class="btn sm" id="wfAddNodeBtn">+ Node</button>
        </div>
      </div>
      <div class="row">
        <div class="field">
          <label>Entry Node</label>
          <select id="wfEntrySelect">${nodeIds.map((nid) => `<option value="${escapeHtml(nid)}" ${wf.entry === nid ? 'selected' : ''}>${escapeHtml(nid)}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>Error Policy</label>
          <select id="wfPolicySelect">
            <option value="abort" ${wf.error_policy === 'abort' ? 'selected' : ''}>Abort on Error</option>
            <option value="continue_with_warning" ${wf.error_policy !== 'abort' ? 'selected' : ''}>Continue + Warning</option>
          </select>
        </div>
      </div>
      <div id="wfNodesList" class="panel-section" style="gap:8px;">
        ${nodeIds
          .map((nid) => {
            const nd = wf.nodes[nid] || {};
            const tr = traceMap[nid];
            const trCls = tr ? `trace-${tr.status}` : '';
            return `
            <div class="wf-node-card ${trCls}" data-wf-node="${escapeHtml(nid)}">
              <div class="row" style="justify-content:space-between;">
                <strong style="font-family:var(--mono);font-size:12px;">${escapeHtml(nid)}</strong>
                <div class="row" style="flex:0 0 auto;gap:4px;">
                  <select data-wf-kind="${escapeHtml(nid)}" style="width:auto;padding:2px 6px;font-size:11.5px;">
                    <option value="action" ${nd.kind === 'action' ? 'selected' : ''}>Action</option>
                    <option value="condition" ${nd.kind === 'condition' ? 'selected' : ''}>If / Else</option>
                    <option value="delay" ${nd.kind === 'delay' ? 'selected' : ''}>Delay</option>
                    <option value="set_var" ${nd.kind === 'set_var' ? 'selected' : ''}>Set Var</option>
                    <option value="loop" ${nd.kind === 'loop' ? 'selected' : ''}>Bounded Loop</option>
                  </select>
                  ${nodeIds.length > 1 ? `<button type="button" class="btn sm danger" data-wf-del="${escapeHtml(nid)}" style="padding:2px 6px;">✕</button>` : ''}
                </div>
              </div>
              ${
                nd.kind === 'condition'
                  ? `
                <div class="row">
                  <input type="text" data-wf-f="left" data-nid="${escapeHtml(nid)}" placeholder="{{state.obs.connected}}" value="${escapeHtml(String(nd.expr?.left ?? ''))}" />
                  <select data-wf-f="op" data-nid="${escapeHtml(nid)}" style="flex:0 0 74px;">
                    ${['eq', 'neq', 'contains', 'gt', 'lt', 'truthy'].map((op) => `<option value="${op}" ${(nd.expr?.op || 'eq') === op ? 'selected' : ''}>${op}</option>`).join('')}
                  </select>
                  <input type="text" data-wf-f="right" data-nid="${escapeHtml(nid)}" placeholder="true" value="${escapeHtml(String(nd.expr?.right ?? ''))}" />
                </div>
                <div class="row">
                  <div class="field"><label>Then →</label><select data-wf-edge="then" data-nid="${escapeHtml(nid)}">${nodeOptions(nd.then)}</select></div>
                  <div class="field"><label>Else →</label><select data-wf-edge="else" data-nid="${escapeHtml(nid)}">${nodeOptions(nd.else)}</select></div>
                </div>`
                  : nd.kind === 'delay'
                    ? `
                <div class="row">
                  <div class="field"><label>Delay (ms)</label><input type="number" data-wf-f="delay_ms" data-nid="${escapeHtml(nid)}" min="0" max="15000" value="${Number(nd.delay_ms ?? 250)}" /></div>
                  <div class="field"><label>Next →</label><select data-wf-edge="next" data-nid="${escapeHtml(nid)}">${nodeOptions(nd.next)}</select></div>
                </div>`
                    : nd.kind === 'set_var'
                      ? `
                <div class="row">
                  <input type="text" data-wf-f="var_name" data-nid="${escapeHtml(nid)}" placeholder="var name" value="${escapeHtml(nd.name || '')}" />
                  <input type="text" data-wf-f="var_val" data-nid="${escapeHtml(nid)}" placeholder="value" value="${escapeHtml(String(nd.value ?? ''))}" />
                </div>
                <div class="field"><label>Next →</label><select data-wf-edge="next" data-nid="${escapeHtml(nid)}">${nodeOptions(nd.next)}</select></div>`
                      : nd.kind === 'loop'
                        ? `
                <div class="row">
                  <div class="field"><label>Max Iter (≤50)</label><input type="number" data-wf-f="max_iterations" data-nid="${escapeHtml(nid)}" min="1" max="50" value="${Number(nd.max_iterations ?? 5)}" /></div>
                  <div class="field"><label>Delay (ms)</label><input type="number" data-wf-f="delay_ms" data-nid="${escapeHtml(nid)}" min="0" max="5000" value="${Number(nd.delay_ms ?? 250)}" /></div>
                </div>
                <div class="field"><label>Next →</label><select data-wf-edge="next" data-nid="${escapeHtml(nid)}">${nodeOptions(nd.next)}</select></div>`
                        : `
                <div class="row">
                  <div class="field">
                    <label>Action JSON / Type</label>
                    <select data-wf-acttype="${escapeHtml(nid)}">
                      ${['hotkey', 'media', 'mic', 'volume', 'obs', 'soundboard', 'window', 'webhook'].map((t) => `<option value="${t}" ${(nd.action?.type || 'hotkey') === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field"><label>Next →</label><select data-wf-edge="next" data-nid="${escapeHtml(nid)}">${nodeOptions(nd.next)}</select></div>
                </div>`
              }
              ${tr ? `<div class="wf-trace-row"><span>${escapeHtml(tr.detail || tr.status)}</span><span style="color:var(--text-muted);">${tr.duration_ms ?? 0}ms</span></div>` : ''}
            </div>`;
          })
          .join('')}
      </div>
      <div id="wfDebugSummary" style="font-size:12px;color:var(--text-muted);"></div>
    `;

    document.getElementById('wfEntrySelect').addEventListener('change', (e) => { wf.entry = e.target.value; });
    document.getElementById('wfPolicySelect').addEventListener('change', (e) => { wf.error_policy = e.target.value; });
    document.getElementById('wfAddNodeBtn').addEventListener('click', () => {
      pushUndoState();
      let idx = nodeIds.length + 1;
      while (wf.nodes[`n${idx}`]) idx++;
      wf.nodes[`n${idx}`] = { kind: 'delay', delay_ms: 250, next: null };
      renderActionSection(btn);
    });
    sec.querySelectorAll('[data-wf-del]').forEach((b) => {
      b.addEventListener('click', () => {
        pushUndoState();
        const delId = b.dataset.wfDel;
        delete wf.nodes[delId];
        if (wf.entry === delId) wf.entry = Object.keys(wf.nodes)[0] || '';
        Object.values(wf.nodes).forEach((n) => {
          if (n.next === delId) n.next = null;
          if (n.then === delId) n.then = null;
          if (n.else === delId) n.else = null;
        });
        renderActionSection(btn);
      });
    });
    sec.querySelectorAll('[data-wf-kind]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const nid = sel.dataset.wfKind;
        const k = sel.value;
        if (k === 'condition') wf.nodes[nid] = { kind: 'condition', expr: { op: 'eq', left: '{{state.obs.connected}}', right: true }, then: null, else: null };
        else if (k === 'delay') wf.nodes[nid] = { kind: 'delay', delay_ms: 250, next: null };
        else if (k === 'set_var') wf.nodes[nid] = { kind: 'set_var', scope: 'local', name: 'flag', value: '1', next: null };
        else if (k === 'loop') wf.nodes[nid] = { kind: 'loop', max_iterations: 5, delay_ms: 200, next: null };
        else wf.nodes[nid] = { kind: 'action', action: { type: 'media', mode: 'play_pause' }, next: null };
        renderActionSection(btn);
      });
    });
    sec.querySelectorAll('[data-wf-edge]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const nd = wf.nodes[sel.dataset.nid];
        if (nd) nd[sel.dataset.wfEdge] = sel.value || null;
      });
    });
    sec.querySelectorAll('[data-wf-acttype]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const nd = wf.nodes[sel.dataset.wfActtype];
        if (nd) nd.action = defaultActionForType(sel.value);
      });
    });
    sec.querySelectorAll('[data-wf-f]').forEach((inp) => {
      const evt = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evt, () => {
        const nd = wf.nodes[inp.dataset.nid];
        if (!nd) return;
        const f = inp.dataset.wfF;
        if (f === 'left' || f === 'right' || f === 'op') {
          nd.expr = nd.expr || { op: 'eq', left: '', right: '' };
          nd.expr[f] = inp.value;
        } else if (f === 'delay_ms' || f === 'max_iterations') {
          nd[f] = Number(inp.value) || 0;
        } else if (f === 'var_name') {
          nd.name = inp.value;
        } else if (f === 'var_val') {
          nd.value = inp.value;
        }
      });
    });
    document.getElementById('wfDryRunBtn').addEventListener('click', async () => {
      try {
        const resp = await fetch('/api/workflows/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tactil-Request': '1' },
          body: JSON.stringify({ workflow: wf, dry_run: true }),
        });
        const data = await resp.json();
        const tMap = {};
        (data.trace || []).forEach((item) => { tMap[item.node_id] = item; });
        btn._lastWfTrace = tMap;
        renderActionSection(btn);
        const sumEl = document.getElementById('wfDebugSummary');
        if (sumEl) {
          sumEl.textContent = data.ok
            ? `Dry-Run passed: ${data.steps_run} node(s) evaluated in ${data.duration_ms}ms (no side effects fired).`
            : `Validation / Dry-Run Error: ${data.error}`;
          sumEl.style.color = data.ok ? '#86efac' : '#fca5a5';
        }
      } catch {
        showToast('Dry-run debugger failed', true);
      }
    });
    return;
  }

  if (btn.type === 'encoder') {
    btn.step_up_action = btn.step_up_action || { type: 'volume', mode: 'up', step: 4 };
    btn.step_down_action = btn.step_down_action || { type: 'volume', mode: 'down', step: 4 };
    btn.press_action = btn.press_action || { type: 'volume', mode: 'toggle_mute' };
    sec.innerHTML = `
      <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
        Maps to rotary detents on hardware dials and degrades cleanly into a <strong>− / Tap / +</strong> split tile on touch screens.
      </p>
      <div id="encUpMount" class="panel-section"></div>
      <div class="divider"></div>
      <div id="encDownMount" class="panel-section"></div>
      <div class="divider"></div>
      <div id="encPressMount" class="panel-section"></div>
    `;
    renderSingleActionEditor(document.getElementById('encUpMount'), btn.step_up_action, 'Clockwise / + Action', (u) => { btn.step_up_action = u; });
    renderSingleActionEditor(document.getElementById('encDownMount'), btn.step_down_action, 'Counter-Clockwise / − Action', (u) => { btn.step_down_action = u; });
    renderSingleActionEditor(document.getElementById('encPressMount'), btn.press_action, 'Center Press Action', (u) => { btn.press_action = u; });
    return;
  }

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
    ['plugin', 'Sandboxed Plugin Action'],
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
    case 'plugin': return { type: 'plugin', plugin_id: state.plugins?.[0]?.id || 'hello_sandbox', command: 'greet', params: {} };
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
        <div class="row">
          <div class="field">
            <label>Fade In (ms)</label>
            <input type="number" data-f="fade_in_ms" min="0" max="5000" step="25" value="${action.fade_in_ms ?? 0}" />
          </div>
          <div class="field">
            <label>Fade Out (ms)</label>
            <input type="number" data-f="fade_out_ms" min="0" max="5000" step="25" value="${action.fade_out_ms ?? 0}" />
          </div>
        </div>
        <div class="row">
          <div class="field">
            <label>Duck Apps (comma-separated)</label>
            <input type="text" data-f="duck_apps" placeholder="e.g. Spotify.exe, chrome.exe" value="${escapeHtml(Array.isArray(action.duck_apps) ? action.duck_apps.join(', ') : (action.duck_apps || ''))}" />
          </div>
          <div class="field" style="flex:0 0 92px;">
            <label>Duck To (%)</label>
            <input type="number" data-f="duck_pct" min="5" max="95" value="${action.duck_pct ?? 35}" />
          </div>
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
            headers: { 'X-Tactil-Request': '1' },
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

  if (t === 'plugin') {
    const plugs = state.plugins || [];
    const selPlug = plugs.find((p) => p.id === action.plugin_id) || plugs[0];
    const acts = selPlug?.actions || [{ id: 'greet', label: 'Greet' }];
    container.innerHTML = `
      <div class="field">
        <label>Sandboxed Plugin</label>
        <select data-f="plugin_id">
          ${plugs.map((p) => `<option value="${escapeHtml(p.id)}" ${action.plugin_id === p.id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.status)})</option>`).join('') || '<option value="hello_sandbox">hello_sandbox</option>'}
        </select>
      </div>
      <div class="field">
        <label>Plugin Command</label>
        <select data-f="command">
          ${acts.map((a) => `<option value="${escapeHtml(a.id)}" ${action.command === a.id ? 'selected' : ''}>${escapeHtml(a.label || a.id)}</option>`).join('')}
        </select>
      </div>
    `;
    bindSimpleFields(container, action, () => renderActionFields(container, action));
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
  pushUndoState();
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
function updateAiPromptPreview() {
  if (!els.aiPromptPreview) return;
  els.aiPromptPreview.value = buildAiProfilePrompt({
    app: els.aiPromptAppInput?.value || '',
    grid: els.aiPromptGridInput?.value || '5x3',
    pages: els.aiPromptPagesInput?.value || '1',
    details: els.aiPromptDetailsInput?.value || '',
  });
}

function openAiPromptModal() {
  if (!els.aiPromptModal) return;
  els.presetModal?.classList.add('hidden');
  const prof = getProfile();
  if (prof && els.aiPromptGridInput && !els.aiPromptAppInput?.value) {
    els.aiPromptGridInput.value = `${prof.cols || 5}x${prof.rows || 3}`;
  }
  updateAiPromptPreview();
  els.aiPromptModal.classList.remove('hidden');
  els.aiPromptAppInput?.focus();
}

function closeAiPromptModal() {
  els.aiPromptModal?.classList.add('hidden');
}

if (els.copyAiPromptBtn) {
  els.copyAiPromptBtn.addEventListener('click', openAiPromptModal);
}
if (els.toolsAiPromptBtn) {
  els.toolsAiPromptBtn.addEventListener('click', openAiPromptModal);
}
if (els.aiPromptModal) {
  els.closeAiPromptModalBtn?.addEventListener('click', closeAiPromptModal);
  els.cancelAiPromptBtn?.addEventListener('click', closeAiPromptModal);
  els.aiPromptModal.addEventListener('click', (e) => {
    if (e.target === els.aiPromptModal) closeAiPromptModal();
  });
  [els.aiPromptAppInput, els.aiPromptGridInput, els.aiPromptPagesInput, els.aiPromptDetailsInput].forEach((inp) => {
    inp?.addEventListener('input', updateAiPromptPreview);
  });
  els.aiPromptGridChips?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-ai-grid]');
    if (!chip) return;
    els.aiPromptGridInput.value = chip.dataset.aiGrid;
    els.aiPromptGridChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
    updateAiPromptPreview();
  });
  els.copyBuiltAiPromptBtn?.addEventListener('click', async () => {
    updateAiPromptPreview();
    const text = els.aiPromptPreview.value || AI_PROFILE_PROMPT;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        els.aiPromptPreview.select();
        document.execCommand('copy');
      }
      const appName = (els.aiPromptAppInput?.value || '').trim();
      showToast(
        appName
          ? `Copied AI prompt for "${appName}"! Paste into your AI, then Import JSON.`
          : 'AI Prompt copied! Paste into ChatGPT/Claude/Gemini, then Import JSON.'
      );
      closeAiPromptModal();
    } catch {
      showToast('Could not access clipboard', true);
    }
  });
}
els.presetModal.addEventListener('click', (e) => {
  if (e.target === els.presetModal) els.presetModal.classList.add('hidden');
});
els.presetGallery.addEventListener('click', async (e) => {
  const card = e.target.closest('[data-preset-key]');
  if (!card) return;
  const preset = PRESET_PROFILES.find((p) => p.key === card.dataset.presetKey);
  if (!preset) return;
  pushUndoState();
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
  pushUndoState();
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
    pushUndoState();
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
  pushUndoState();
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
  pushUndoState();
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
        'X-Tactil-Request': '1',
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
  a.download = `tactil-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

let pendingImportData = null;

function closeImportModal() {
  pendingImportData = null;
  els.importModal.classList.add('hidden');
}

els.closeImportModalBtn.addEventListener('click', closeImportModal);
els.importModal.addEventListener('click', (e) => {
  if (e.target === els.importModal) closeImportModal();
});

els.importBtn.addEventListener('click', () => els.importFileInput.click());
els.importFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    let parsed = raw;
    // Also support importing a single profile object directly
    if (!Array.isArray(parsed.profiles) && Array.isArray(parsed.pages)) {
      parsed = { version: 1, profiles: [parsed] };
    }
    if (!Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
      throw new Error('Invalid Tactil JSON (no profiles found)');
    }

    // Count pages, tiles, and inspect for executable actions
    let pageCount = 0;
    let tileCount = 0;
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
        tileCount++;
        scanAction(b.action);
        scanAction(b.off_action);
        if (b.type === 'folder' && b.folder?.buttons) scanButtons(b.folder.buttons);
      });
    };

    parsed.profiles.forEach((p) => {
      const pgs = p.pages || [];
      pageCount += pgs.length;
      pgs.forEach((pg) => scanButtons(pg.buttons));
    });

    const profNames = parsed.profiles.map((p) => p.name || 'Unnamed').slice(0, 6);
    const moreText = parsed.profiles.length > 6 ? ` +${parsed.profiles.length - 6} more` : '';
    els.importSummaryBox.innerHTML = `
      <div><strong>${escapeHtml(file.name)}</strong></div>
      <div style="color:var(--text-muted);margin-top:4px;">
        ${parsed.profiles.length} profile${parsed.profiles.length === 1 ? '' : 's'} · ${pageCount} page${pageCount === 1 ? '' : 's'} · ${tileCount} tile${tileCount === 1 ? '' : 's'}
      </div>
      <div style="margin-top:4px;font-size:12px;">${escapeHtml(profNames.join(', ') + moreText)}</div>
    `;

    if (shellCount + launchCount + webhookCount > 0) {
      const parts = [];
      if (shellCount) parts.push(`${shellCount} shell command(s)`);
      if (launchCount) parts.push(`${launchCount} app launch action(s)`);
      if (webhookCount) parts.push(`${webhookCount} HTTP webhook(s)`);
      els.importSecurityWarn.textContent = `Security Notice: Contains ${parts.join(', ')}. Only import backups from sources you trust.`;
      els.importSecurityWarn.classList.remove('hidden');
    } else {
      els.importSecurityWarn.classList.add('hidden');
    }

    pendingImportData = parsed;
    els.importModal.classList.remove('hidden');
  } catch (err) {
    showToast(err.message || 'Import failed', true);
  }
});

els.importMergeBtn.addEventListener('click', async () => {
  if (!pendingImportData) return;
  try {
    await fetch('/api/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Tactil-Request': '1' },
      body: JSON.stringify({ label: 'Pre-Import Backup (Merge)' }),
    });
  } catch {}
  pushUndoState();
  const importedProfiles = pendingImportData.profiles.map((p) => deepCloneProfile(p, p.name || 'Imported Profile'));
  state.config.profiles = state.config.profiles || [];
  state.config.profiles.push(...importedProfiles);
  state.profileId = importedProfiles[0]?.id || state.profileId;
  state.pageIndex = 0;
  state.folderStack = [];
  state.selectedSlot = null;
  closeImportModal();
  await saveConfig(true);
  renderAll();
  showToast(`Added ${importedProfiles.length} profile${importedProfiles.length === 1 ? '' : 's'} to your deck`);
});

els.importReplaceBtn.addEventListener('click', async () => {
  if (!pendingImportData) return;
  try {
    await fetch('/api/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Tactil-Request': '1' },
      body: JSON.stringify({ label: 'Pre-Import Backup (Replace)' }),
    });
  } catch {}
  pushUndoState();
  const preservedSettings = state.config?.settings || {};
  state.config = pendingImportData;
  state.config.settings = { ...preservedSettings, ...(state.config.settings || {}) };
  state.profileId = state.config.profiles[0]?.id || null;
  state.pageIndex = 0;
  state.folderStack = [];
  state.selectedSlot = null;
  closeImportModal();
  await saveConfig(true);
  renderAll();
  showToast('Replaced configuration from JSON');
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
      'X-Tactil-Request': '1',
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
if (els.appVersionPill) {
  els.appVersionPill.addEventListener('click', () => {
    els.updateModal.classList.remove('hidden');
    runUpdateCheck();
  });
}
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
      headers: { 'X-Tactil-Request': '1' },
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
        pushUndoState();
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
  if (targetSlot !== srcSlot) {
    pushUndoState();
  }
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
        pushUndoState();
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
        pushUndoState();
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
        pushUndoState();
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
        pushUndoState();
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
        pushUndoState();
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
          pushUndoState();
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
          pushUndoState();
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

  if (btn.type === 'encoder') {
    btn.step_up_action = btn.step_up_action || { type: 'volume', mode: 'up', step: 4 };
    btn.step_down_action = btn.step_down_action || { type: 'volume', mode: 'down', step: 4 };
    btn.press_action = btn.press_action || { type: 'volume', mode: 'toggle_mute' };
    sec.innerHTML = `
      <p style="font-size:12.5px;color:var(--text-muted);margin:0;">
        Maps to rotary detents on hardware dials and degrades cleanly into a <strong>− / Tap / +</strong> split tile on touch screens.
      </p>
      <div id="encUpMount" class="panel-section"></div>
      <div class="divider"></div>
      <div id="encDownMount" class="panel-section"></div>
      <div class="divider"></div>
      <div id="encPressMount" class="panel-section"></div>
    `;
    renderSingleActionEditor(document.getElementById('encUpMount'), btn.step_up_action, 'Clockwise / + Action', (u) => { btn.step_up_action = u; });
    renderSingleActionEditor(document.getElementById('encDownMount'), btn.step_down_action, 'Counter-Clockwise / − Action', (u) => { btn.step_down_action = u; });
    renderSingleActionEditor(document.getElementById('encPressMount'), btn.press_action, 'Center Press Action', (u) => { btn.press_action = u; });
    return;
  }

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
              'X-Tactil-Request': '1',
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
        pushUndoState();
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
        pushUndoState();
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
        pushUndoState();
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

// ---------- Undo / Redo History Stack (50 steps) ----------

const historyStack = {
  undo: [],
  redo: [],
  max: 50,
};

function updateUndoButtons() {
  if (els.undoBtn) els.undoBtn.disabled = historyStack.undo.length === 0;
  if (els.redoBtn) els.redoBtn.disabled = historyStack.redo.length === 0;
}

function pushUndoState() {
  if (!state.config) return;
  historyStack.undo.push(JSON.stringify(state.config));
  if (historyStack.undo.length > historyStack.max) historyStack.undo.shift();
  historyStack.redo = [];
  updateUndoButtons();
}

async function performUndo() {
  if (!historyStack.undo.length || !state.config) return;
  historyStack.redo.push(JSON.stringify(state.config));
  state.config = JSON.parse(historyStack.undo.pop());
  if (!state.config.profiles.some((p) => p.id === state.profileId)) {
    state.profileId = state.config.profiles[0]?.id || null;
    state.pageIndex = 0;
  }
  state.folderStack = [];
  state.selectedSlot = null;
  updateUndoButtons();
  renderAll();
  await saveConfig(true);
  showToast('Undone');
}

async function performRedo() {
  if (!historyStack.redo.length || !state.config) return;
  historyStack.undo.push(JSON.stringify(state.config));
  state.config = JSON.parse(historyStack.redo.pop());
  if (!state.config.profiles.some((p) => p.id === state.profileId)) {
    state.profileId = state.config.profiles[0]?.id || null;
    state.pageIndex = 0;
  }
  state.folderStack = [];
  state.selectedSlot = null;
  updateUndoButtons();
  renderAll();
  await saveConfig(true);
  showToast('Redone');
}

if (els.undoBtn) els.undoBtn.addEventListener('click', performUndo);
if (els.redoBtn) els.redoBtn.addEventListener('click', performRedo);

// ---------- Command Palette (Ctrl+K Jump-to-Key) ----------

let cmdMatches = [];
let cmdActiveIdx = 0;

function buildCommandIndex() {
  const items = [];
  const profiles = state.config?.profiles || [];
  profiles.forEach((prof) => {
    items.push({
      kind: 'Profile',
      title: prof.name || 'Profile',
      sub: `${prof.cols}×${prof.rows} · ${(prof.pages || []).length} page(s)`,
      search: `profile ${prof.name || ''}`.toLowerCase(),
      run: () => {
        state.profileId = prof.id;
        state.pageIndex = 0;
        state.folderStack = [];
        state.selectedSlot = null;
        renderAll();
      },
    });
    (prof.pages || []).forEach((pg, pageIdx) => {
      Object.entries(pg.buttons || {}).forEach(([slotKey, btn]) => {
        if (!btn) return;
        const keysStr = Array.isArray(btn.action?.keys) ? btn.action.keys.join('+') : '';
        const actType = btn.type === 'widget' ? btn.widget_kind : (btn.action?.type || btn.type);
        items.push({
          kind: 'Tile',
          title: btn.label || `Slot #${Number(slotKey) + 1}`,
          sub: `${prof.name} / ${pg.name || `Page ${pageIdx + 1}`} · #${Number(slotKey) + 1}${keysStr ? ` · ${keysStr}` : ''}`,
          search: `${btn.label || ''} ${btn.active_label || ''} ${prof.name || ''} ${pg.name || ''} ${actType || ''} ${keysStr}`.toLowerCase(),
          run: () => {
            state.profileId = prof.id;
            state.pageIndex = pageIdx;
            state.folderStack = [];
            state.selectedSlot = Number(slotKey);
            renderAll();
            const el = els.previewGrid.querySelector(`.deck-key[data-slot="${slotKey}"]`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.classList.remove('spotlight-pulse');
              void el.offsetWidth;
              el.classList.add('spotlight-pulse');
            }
          },
        });
      });
    });
  });
  return items;
}

function renderCommandPalette() {
  const q = (els.cmdPaletteInput.value || '').trim().toLowerCase();
  const all = buildCommandIndex();
  cmdMatches = q ? all.filter((it) => q.split(/\s+/).every((tok) => it.search.includes(tok))) : all.slice(0, 24);
  cmdActiveIdx = Math.min(cmdActiveIdx, Math.max(0, cmdMatches.length - 1));

  if (!cmdMatches.length) {
    els.cmdPaletteList.innerHTML = '<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:13px;">No matching profiles or tiles</div>';
    return;
  }

  els.cmdPaletteList.innerHTML = cmdMatches
    .slice(0, 30)
    .map(
      (it, idx) => `
      <button type="button" class="cmd-item ${idx === cmdActiveIdx ? 'active' : ''}" data-cmd-idx="${idx}">
        <span><strong>${escapeHtml(it.title)}</strong></span>
        <span class="cmd-item-sub">${escapeHtml(it.sub)}</span>
      </button>`
    )
    .join('');
}

function openCommandPalette() {
  els.cmdPaletteInput.value = '';
  cmdActiveIdx = 0;
  els.cmdPaletteModal.classList.remove('hidden');
  renderCommandPalette();
  els.cmdPaletteInput.focus();
}

function closeCommandPalette() {
  els.cmdPaletteModal.classList.add('hidden');
}

if (els.cmdPaletteBtn) els.cmdPaletteBtn.addEventListener('click', openCommandPalette);
if (els.cmdPaletteModal) {
  els.cmdPaletteModal.addEventListener('click', (e) => {
    if (e.target === els.cmdPaletteModal) closeCommandPalette();
  });
  els.cmdPaletteInput.addEventListener('input', () => {
    cmdActiveIdx = 0;
    renderCommandPalette();
  });
  els.cmdPaletteInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeCommandPalette();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdMatches.length) cmdActiveIdx = (cmdActiveIdx + 1) % Math.min(30, cmdMatches.length);
      renderCommandPalette();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const n = Math.min(30, cmdMatches.length);
      if (n) cmdActiveIdx = (cmdActiveIdx - 1 + n) % n;
      renderCommandPalette();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = cmdMatches[cmdActiveIdx];
      closeCommandPalette();
      if (chosen) chosen.run();
    }
  });
  els.cmdPaletteList.addEventListener('click', (e) => {
    const row = e.target.closest('[data-cmd-idx]');
    if (!row) return;
    const chosen = cmdMatches[Number(row.dataset.cmdIdx)];
    closeCommandPalette();
    if (chosen) chosen.run();
  });
}

// Global keyboard shortcuts: Ctrl+K (Command Palette), Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
window.addEventListener('keydown', (e) => {
  if (state.recordingHotkey) return;
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  const isEditingText = tag === 'input' || tag === 'textarea' || tag === 'select';

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (els.cmdPaletteModal.classList.contains('hidden')) openCommandPalette();
    else closeCommandPalette();
    return;
  }

  if (isEditingText) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    e.preventDefault();
    performUndo();
  } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
    e.preventDefault();
    performRedo();
  }
});

// ---------- Windows DPAPI Secrets Vault Modal ----------

async function refreshVaultKeys() {
  if (!els.vaultKeyList) return;
  try {
    const resp = await fetch('/api/vault/keys');
    const data = await resp.json();
    const keys = data.keys || [];
    if (!keys.length) {
      els.vaultKeyList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);padding:8px;">No secrets stored yet. Add a token or password above.</span>';
      return;
    }
    els.vaultKeyList.innerHTML = keys
      .map(
        (k) => `
        <div class="app-icon-row" style="cursor:default;">
          <span style="font-family:var(--mono);font-size:12px;">{{secret:${escapeHtml(k)}}}</span>
          <div class="row" style="flex:0 0 auto;gap:4px;">
            <button type="button" class="btn sm" data-vault-copy="${escapeHtml(k)}">Copy Ref</button>
            <button type="button" class="btn sm danger" data-vault-del="${escapeHtml(k)}">✕</button>
          </div>
        </div>`
      )
      .join('');
  } catch {
    els.vaultKeyList.innerHTML = '<span style="font-size:12px;color:#fca5a5;padding:8px;">Could not load vault</span>';
  }
}

if (els.vaultModalBtn) {
  els.vaultModalBtn.addEventListener('click', () => {
    els.vaultModal.classList.remove('hidden');
    refreshVaultKeys();
  });
  els.closeVaultModalBtn.addEventListener('click', () => els.vaultModal.classList.add('hidden'));
  els.vaultModal.addEventListener('click', (e) => {
    if (e.target === els.vaultModal) els.vaultModal.classList.add('hidden');
  });
  els.vaultAddBtn.addEventListener('click', async () => {
    const name = els.vaultKeyInput.value.trim();
    const value = els.vaultValInput.value;
    if (!name || !value) {
      showToast('Enter both a secret name and value', true);
      return;
    }
    try {
      const resp = await fetch('/api/vault/set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Tactil-Request': '1' },
        body: JSON.stringify({ name, value }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || 'Save failed');
      els.vaultKeyInput.value = '';
      els.vaultValInput.value = '';
      showToast(`Saved secret "{{secret:${name}}}" in Windows DPAPI vault`);
      refreshVaultKeys();
    } catch (err) {
      showToast(err.message || 'Could not save secret', true);
    }
  });
  els.vaultKeyList.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-vault-copy]');
    if (copyBtn) {
      const ref = `{{secret:${copyBtn.dataset.vaultCopy}}}`;
      try { await navigator.clipboard.writeText(ref); } catch {}
      showToast(`Copied ${ref}`);
      return;
    }
    const delBtn = e.target.closest('[data-vault-del]');
    if (delBtn) {
      const name = delBtn.dataset.vaultDel;
      await fetch(`/api/vault/${encodeURIComponent(name)}`, {
        method: 'DELETE',
        headers: { 'X-Tactil-Request': '1' },
      });
      showToast(`Deleted secret "${name}"`);
      refreshVaultKeys();
    }
  });
}

// ---------- Templates & Global Dock Bar Modal ----------

function renderStudioModal() {
  if (!state.config) return;
  state.config.templates = state.config.templates || [];
  state.config.global_layers = state.config.global_layers || [];

  els.templateList.innerHTML = state.config.templates.length
    ? state.config.templates
        .map(
          (t) => `
          <div class="wf-node-card" data-tpl-id="${escapeHtml(t.id)}">
            <div class="row">
              <input type="text" data-tpl-f="name" value="${escapeHtml(t.name || 'Template')}" style="font-weight:600;" />
              <input type="color" data-tpl-f="color" value="${escapeHtml(t.color || '#1e293b')}" title="Base Color" style="padding:2px;height:30px;flex:0 0 42px;" />
              <input type="color" data-tpl-f="active_color" value="${escapeHtml(t.active_color || '#dc2626')}" title="Active Color" style="padding:2px;height:30px;flex:0 0 42px;" />
              <input type="color" data-tpl-f="text_color" value="${escapeHtml(t.text_color || '#ffffff')}" title="Text Color" style="padding:2px;height:30px;flex:0 0 42px;" />
              <button type="button" class="btn sm danger" data-tpl-del="${escapeHtml(t.id)}" style="flex:0 0 auto;">✕</button>
            </div>
          </div>`
        )
        .join('')
    : '<span style="font-size:12px;color:var(--text-muted);">No key templates yet. Click + New Template above.</span>';

  els.templateList.querySelectorAll('[data-tpl-id]').forEach((card) => {
    const tid = card.dataset.tplId;
    const tpl = state.config.templates.find((t) => t.id === tid);
    if (!tpl) return;
    card.querySelectorAll('[data-tpl-f]').forEach((inp) => {
      inp.addEventListener('input', () => {
        tpl[inp.dataset.tplF] = inp.value;
        renderPreview();
      });
      inp.addEventListener('change', () => saveConfig(true));
    });
  });

  els.templateList.querySelectorAll('[data-tpl-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushUndoState();
      const tid = btn.dataset.tplDel;
      state.config.templates = state.config.templates.filter((t) => t.id !== tid);
      renderStudioModal();
      renderPreview();
      saveConfig(true);
    });
  });

  let dock = state.config.global_layers[0];
  if (!dock) {
    dock = { id: 'layer_global_dock', name: 'Global Dock Bar', anchor: 'bottom', enabled: false, excluded_profiles: [], buttons: {} };
    state.config.global_layers.push(dock);
  }
  els.globalDockEnabledInput.checked = Boolean(dock.enabled);
  const excluded = new Set(dock.excluded_profiles || []);
  els.globalDockExcludeList.innerHTML = (state.config.profiles || [])
    .map(
      (p) => `<button type="button" class="chip ${!excluded.has(p.id) ? 'active' : ''}" data-dock-prof="${escapeHtml(p.id)}" title="Toggle Global Dock visibility on this profile">${!excluded.has(p.id) ? '✓ ' : ''}${escapeHtml(p.name)}</button>`
    )
    .join('');

  els.globalDockExcludeList.querySelectorAll('[data-dock-prof]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const pid = chip.dataset.dockProf;
      dock.excluded_profiles = dock.excluded_profiles || [];
      if (dock.excluded_profiles.includes(pid)) {
        dock.excluded_profiles = dock.excluded_profiles.filter((x) => x !== pid);
      } else {
        dock.excluded_profiles.push(pid);
      }
      renderStudioModal();
      saveConfig(true);
    });
  });
}

if (els.studioModalBtn) {
  els.studioModalBtn.addEventListener('click', () => {
    els.studioModal.classList.remove('hidden');
    renderStudioModal();
  });
  els.closeStudioModalBtn.addEventListener('click', () => els.studioModal.classList.add('hidden'));
  els.studioModal.addEventListener('click', (e) => {
    if (e.target === els.studioModal) els.studioModal.classList.add('hidden');
  });
  els.addTemplateBtn.addEventListener('click', () => {
    pushUndoState();
    state.config.templates = state.config.templates || [];
    state.config.templates.push({
      id: uid('tpl'),
      name: `Template ${state.config.templates.length + 1}`,
      color: '#1e3a5f',
      active_color: '#2563eb',
      text_color: '#ffffff',
      icon_fit: 'contain',
    });
    renderStudioModal();
    saveConfig(true);
  });
  els.globalDockEnabledInput.addEventListener('change', (e) => {
    const dock = state.config.global_layers?.[0];
    if (dock) {
      dock.enabled = e.target.checked;
      saveConfig(true);
      showToast(dock.enabled ? 'Global Dock Bar enabled on Touch Decks' : 'Global Dock Bar hidden');
    }
  });
}

// ---------- Snapshots, Visual Diff, Rollback & Diagnostics Modal ----------

async function refreshSnapshotList() {
  if (!els.snapshotList) return;
  try {
    const resp = await fetch('/api/snapshots');
    const data = await resp.json();
    const snaps = data.snapshots || [];
    if (!snaps.length) {
      els.snapshotList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);padding:6px;">No snapshots yet. Click Create Snapshot above or import a JSON backup.</span>';
      return;
    }
    els.snapshotList.innerHTML = snaps
      .map(
        (s) => `
        <div class="app-icon-row" style="cursor:default;">
          <div style="overflow:hidden;">
            <div style="font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(s.label)}</div>
            <div style="font-size:11px;color:var(--text-muted);">${escapeHtml((s.created_at || '').slice(0, 19).replace('T', ' '))} UTC · ${s.profile_count} prof · ${s.tile_count} tiles</div>
          </div>
          <div class="row" style="flex:0 0 auto;gap:4px;">
            <button type="button" class="btn sm" data-snap-diff="${escapeHtml(s.id)}">Diff</button>
            <button type="button" class="btn sm danger" data-snap-rollback="${escapeHtml(s.id)}">Rollback</button>
          </div>
        </div>`
      )
      .join('');
  } catch {
    els.snapshotList.innerHTML = '<span style="font-size:12px;color:#fca5a5;">Could not load snapshots</span>';
  }
}

if (els.historyModalBtn) {
  els.historyModalBtn.addEventListener('click', () => {
    els.historyModal.classList.remove('hidden');
    els.snapshotDiffBox.classList.add('hidden');
    refreshSnapshotList();
  });
  els.closeHistoryModalBtn.addEventListener('click', () => els.historyModal.classList.add('hidden'));
  els.historyModal.addEventListener('click', (e) => {
    if (e.target === els.historyModal) els.historyModal.classList.add('hidden');
  });
  els.createSnapshotBtn.addEventListener('click', async () => {
    const label = els.snapshotLabelInput.value.trim() || 'Manual Snapshot';
    try {
      const resp = await fetch('/api/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Tactil-Request': '1' },
        body: JSON.stringify({ label }),
      });
      if (!resp.ok) throw new Error('Snapshot failed');
      els.snapshotLabelInput.value = '';
      showToast(`Snapshot "${label}" saved`);
      refreshSnapshotList();
    } catch {
      showToast('Failed to create snapshot', true);
    }
  });
  els.exportDiagnosticsBtn.addEventListener('click', async () => {
    try {
      const resp = await fetch('/api/diagnostics/bundle');
      const bundle = await resp.json();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tactil-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('Redacted diagnostics bundle downloaded');
    } catch {
      showToast('Failed to export diagnostics', true);
    }
  });
  els.snapshotList.addEventListener('click', async (e) => {
    const diffBtn = e.target.closest('[data-snap-diff]');
    if (diffBtn) {
      const sid = diffBtn.dataset.snapDiff;
      try {
        const resp = await fetch(`/api/snapshots/${encodeURIComponent(sid)}/diff`);
        const data = await resp.json();
        const d = data.diff || {};
        if (!d.has_changes) {
          els.snapshotDiffBox.innerHTML = `<strong>${escapeHtml(data.label)}</strong>: Matches your current live deck (0 differences).`;
        } else {
          const lines = [];
          if (d.added_profiles?.length) lines.push(`<div class="diff-pill-add">+ Profiles added since snapshot: ${escapeHtml(d.added_profiles.join(', '))}</div>`);
          if (d.removed_profiles?.length) lines.push(`<div class="diff-pill-rem">− Profiles removed since snapshot: ${escapeHtml(d.removed_profiles.join(', '))}</div>`);
          if (d.templates_changed) lines.push(`<div class="diff-pill-mod">~ Key Templates modified</div>`);
          if (d.layers_changed) lines.push(`<div class="diff-pill-mod">~ Global Dock Layer modified</div>`);
          (d.changed_tiles || []).slice(0, 25).forEach((t) => {
            const cls = t.change === 'added' ? 'diff-pill-add' : t.change === 'removed' ? 'diff-pill-rem' : 'diff-pill-mod';
            const sym = t.change === 'added' ? '+' : t.change === 'removed' ? '−' : '~';
            lines.push(`<div class="${cls}">${sym} [${escapeHtml(t.profile)} / ${escapeHtml(t.page)} #${Number(t.slot) + 1}] ${escapeHtml(t.label)}</div>`);
          });
          els.snapshotDiffBox.innerHTML = `<div style="margin-bottom:6px;"><strong>Diff vs "${escapeHtml(data.label)}" (${d.total_tile_changes} tile changes):</strong></div>` + lines.join('');
        }
        els.snapshotDiffBox.classList.remove('hidden');
      } catch {
        showToast('Could not load diff', true);
      }
      return;
    }
    const rbBtn = e.target.closest('[data-snap-rollback]');
    if (rbBtn) {
      const sid = rbBtn.dataset.snapRollback;
      try {
        const resp = await fetch(`/api/snapshots/${encodeURIComponent(sid)}/rollback`, {
          method: 'POST',
          headers: { 'X-Tactil-Request': '1' },
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error('Rollback failed');
        state.config = data.config;
        state.profileId = state.config.profiles[0]?.id || null;
        state.pageIndex = 0;
        state.folderStack = [];
        state.selectedSlot = null;
        state.selectedSlots.clear();
        renderAll();
        refreshSnapshotList();
        els.snapshotDiffBox.classList.add('hidden');
        showToast('Rolled back to snapshot (pre-rollback backup saved)');
      } catch {
        showToast('Rollback failed', true);
      }
    }
  });
}

// ---------- Sandboxed Plugins & Multi-Host Modal ----------

function renderHostRegistry() {
  if (!els.hostList || !state.config) return;
  state.config.settings = state.config.settings || {};
  const hosts = state.config.settings.hosts || [];
  if (!hosts.length) {
    els.hostList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">No additional hosts configured. Add a second PC above to enable 1-tap host switching on your Touch Deck.</span>';
    return;
  }
  els.hostList.innerHTML = hosts
    .map(
      (h) => `
      <div class="app-icon-row" style="cursor:default;">
        <div class="row" style="gap:8px;align-items:center;">
          <span style="width:10px;height:10px;border-radius:99px;background:${escapeHtml(h.color || '#38bdf8')};flex:0 0 auto;"></span>
          <div>
            <div style="font-weight:600;font-size:12.5px;">${escapeHtml(h.name || 'Host')}</div>
            <div style="font-family:var(--mono);font-size:11px;color:var(--text-muted);">${escapeHtml(h.url || '')}</div>
          </div>
        </div>
        <button type="button" class="btn sm danger" data-del-host="${escapeHtml(h.id)}" style="flex:0 0 auto;">✕</button>
      </div>`
    )
    .join('');
}

async function refreshPluginList() {
  if (!els.pluginList) return;
  try {
    const resp = await fetch('/api/plugins');
    const data = await resp.json();
    state.plugins = data.plugins || [];
    if (!state.plugins.length) {
      els.pluginList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">No plugins found in data/plugins/.</span>';
      return;
    }
    els.pluginList.innerHTML = state.plugins
      .map((p) => {
        const statusColor = p.status === 'running' ? '#86efac' : p.status === 'quarantined' ? '#fca5a5' : 'var(--text-muted)';
        const compatBadge = p.compatible ? `API v${escapeHtml(p.api_version)} ✓` : `Incompatible (${escapeHtml(p.api_version)})`;
        return `
        <div class="wf-node-card">
          <div class="row" style="justify-content:space-between;">
            <div>
              <strong>${escapeHtml(p.name)}</strong> <span style="font-size:11px;color:var(--text-muted);">v${escapeHtml(p.version)}</span>
              <div style="font-size:11px;color:${statusColor};">
                ● ${escapeHtml(p.status.toUpperCase())}${p.heartbeat_ms != null ? ` · ${p.heartbeat_ms}ms` : ''} · ${compatBadge} · ${p.max_memory_mb}MB Cap
              </div>
              <div style="font-size:11px;color:var(--text-muted);">Permissions: ${escapeHtml((p.permissions || []).join(', ') || 'none')}</div>
              ${p.last_error ? `<div style="font-size:11px;color:#fca5a5;">${escapeHtml(p.last_error)}</div>` : ''}
            </div>
            <div class="row" style="flex:0 0 auto;gap:4px;">
              ${p.status === 'running'
                ? `<button type="button" class="btn sm" data-plug-invoke="${escapeHtml(p.id)}">Test</button><button type="button" class="btn sm danger" data-plug-stop="${escapeHtml(p.id)}">Stop</button>`
                : `<button type="button" class="btn sm primary" data-plug-start="${escapeHtml(p.id)}" ${p.compatible ? '' : 'disabled'}>Start</button>`
              }
            </div>
          </div>
        </div>`;
      })
      .join('');
  } catch {
    els.pluginList.innerHTML = '<span style="font-size:12px;color:#fca5a5;">Could not load plugins</span>';
  }
}

if (els.pluginsModalBtn) {
  els.pluginsModalBtn.addEventListener('click', () => {
    els.pluginsModal.classList.remove('hidden');
    refreshPluginList();
    renderHostRegistry();
  });
  els.closePluginsModalBtn.addEventListener('click', () => els.pluginsModal.classList.add('hidden'));
  els.pluginsModal.addEventListener('click', (e) => {
    if (e.target === els.pluginsModal) els.pluginsModal.classList.add('hidden');
  });
  els.rescanPluginsBtn.addEventListener('click', async () => {
    await fetch('/api/plugins/rescan', { method: 'POST', headers: { 'X-Tactil-Request': '1' } });
    refreshPluginList();
    showToast('Rescanned data/plugins/');
  });
  els.pluginList.addEventListener('click', async (e) => {
    const startBtn = e.target.closest('[data-plug-start]');
    if (startBtn) {
      const pid = startBtn.dataset.plugStart;
      const resp = await fetch(`/api/plugins/${encodeURIComponent(pid)}/start`, { method: 'POST', headers: { 'X-Tactil-Request': '1' } });
      const data = await resp.json();
      showToast(data.ok ? `Started sandboxed plugin "${pid}"` : data.error || 'Start failed', !data.ok);
      refreshPluginList();
      return;
    }
    const stopBtn = e.target.closest('[data-plug-stop]');
    if (stopBtn) {
      const pid = stopBtn.dataset.plugStop;
      await fetch(`/api/plugins/${encodeURIComponent(pid)}/stop`, { method: 'POST', headers: { 'X-Tactil-Request': '1' } });
      showToast(`Stopped plugin "${pid}"`);
      refreshPluginList();
      return;
    }
    const invBtn = e.target.closest('[data-plug-invoke]');
    if (invBtn) {
      const pid = invBtn.dataset.plugInvoke;
      const resp = await fetch(`/api/plugins/${encodeURIComponent(pid)}/invoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Tactil-Request': '1' },
        body: JSON.stringify({ command: 'greet', params: { name: 'Tactil' } }),
      });
      const data = await resp.json();
      showToast(data.ok ? (data.message || `Plugin responded in ${data.duration_ms}ms`) : data.error || 'Invoke failed', !data.ok);
      refreshPluginList();
    }
  });
  els.addHostBtn.addEventListener('click', () => {
    const name = els.hostNameInput.value.trim();
    const url = els.hostUrlInput.value.trim().replace(/\/+$/, '');
    const color = els.hostColorInput.value || '#38bdf8';
    if (!name || !/^https?:\/\//i.test(url)) {
      showToast('Enter a host name and valid http(s):// LAN URL', true);
      return;
    }
    state.config.settings = state.config.settings || {};
    state.config.settings.hosts = state.config.settings.hosts || [];
    state.config.settings.hosts.push({ id: uid('host'), name, url, color });
    els.hostNameInput.value = '';
    els.hostUrlInput.value = '';
    renderHostRegistry();
    saveConfig(true);
    showToast(`Added host "${name}"`);
  });
  els.hostList.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-host]');
    if (!delBtn) return;
    const hid = delBtn.dataset.delHost;
    state.config.settings.hosts = (state.config.settings?.hosts || []).filter((h) => h.id !== hid);
    renderHostRegistry();
    saveConfig(true);
    showToast('Removed host');
  });
}

// ---------- Topbar Tools Popover Menu ----------

function closeToolsMenu() {
  if (!els.toolsMenuPopover) return;
  els.toolsMenuPopover.classList.add('hidden');
  els.toolsMenuBtn?.setAttribute('aria-expanded', 'false');
}

if (els.toolsMenuBtn && els.toolsMenuPopover) {
  els.toolsMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = els.toolsMenuPopover.classList.toggle('hidden');
    els.toolsMenuBtn.setAttribute('aria-expanded', String(!isHidden));
  });
  els.toolsMenuPopover.addEventListener('click', (e) => {
    if (e.target.closest('button.topbar-menu-item')) {
      closeToolsMenu();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!els.toolsMenuPopover.classList.contains('hidden') && !els.toolsMenuPopover.contains(e.target) && !els.toolsMenuBtn.contains(e.target)) {
      closeToolsMenu();
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeToolsMenu();
  });
}

loadInitialData();
