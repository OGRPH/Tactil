// Community-favorite Stream Deck preset profiles curated from Reddit (r/elgato, r/streamdeckprofiles, r/productivity)

function makeId(prefix = 'btn') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function keyBtn(label, icon, color, keys, extra = {}) {
  return {
    id: makeId('btn'),
    label,
    icon: typeof icon === 'string' ? { type: 'svg', value: icon } : icon,
    color,
    text_color: '#ffffff',
    type: 'action',
    action: { type: 'hotkey', keys, hold_ms: 45 },
    ...extra,
  };
}

function actBtn(label, icon, color, action, extra = {}) {
  return {
    id: makeId('btn'),
    label,
    icon: typeof icon === 'string' ? { type: 'svg', value: icon } : icon,
    color,
    text_color: '#ffffff',
    type: 'action',
    action,
    ...extra,
  };
}

function toggleBtn(label, activeLabel, icon, activeIcon, color, activeColor, stateBinding, action) {
  return {
    id: makeId('btn'),
    label,
    active_label: activeLabel,
    icon: typeof icon === 'string' ? { type: 'svg', value: icon } : icon,
    active_icon: typeof activeIcon === 'string' ? { type: 'svg', value: activeIcon } : activeIcon,
    color,
    active_color: activeColor,
    text_color: '#ffffff',
    type: 'toggle',
    state_binding: stateBinding,
    action,
  };
}

function widgetBtn(label, kind, color) {
  return {
    id: makeId('btn'),
    label,
    icon: { type: 'svg', value: 'cpu' },
    color,
    text_color: '#ffffff',
    type: 'widget',
    widget_kind: kind,
  };
}

function timerBtn(label, durationSec, color) {
  return {
    id: makeId('btn'),
    label,
    icon: { type: 'svg', value: 'clock' },
    color,
    text_color: '#ffffff',
    type: 'timer',
    duration_sec: durationSec,
  };
}

export const AI_PROFILE_PROMPT = `You are a Tactil Stream Deck profile generator for Windows.
Generate a single, 100% valid JSON object that can be imported directly into Tactil (Import JSON -> Add / Merge Profiles).

OUTPUT RULES:
- Output ONLY raw valid JSON (no markdown commentary before or after).
- Every button slot key inside \`buttons\` must be a string integer starting at "0" up to "(cols * rows) - 1".
- Every \`id\` must be unique (prof_..., page_..., btn_...).
- Do NOT include \`shell\` actions unless I explicitly ask for PowerShell/CMD commands.
- Keep cols * rows <= 500 and folder nesting depth <= 6.

EXACT JSON SCHEMA:
{
  "version": 1,
  "profiles": [
    {
      "id": "prof_unique_id",
      "name": "Profile Name",
      "cols": 5,
      "rows": 3,
      "auto_switch_apps": ["AppName.exe"],
      "pages": [
        {
          "id": "page_unique_id",
          "name": "Page 1 Name",
          "buttons": {
            "0": {
              "id": "btn_unique_id",
              "label": "Short Label",
              "icon": { "type": "svg", "value": "zap" },
              "color": "#1e3a8a",
              "text_color": "#ffffff",
              "col_span": 1,
              "row_span": 1,
              "type": "action",
              "action": { "type": "hotkey", "keys": ["ctrl", "shift", "m"], "hold_ms": 45 }
            }
          }
        }
      ]
    }
  ]
}

VALID BUTTON TYPES:
1. "action" — Runs \`action\`.
2. "toggle" — Two-state button with active_label, active_icon, active_color, state_binding ("custom"|"mic_mute"|"master_mute"|"obs_record"|"obs_stream"|"obs_replay"|"obs_scene"|"obs_mute"|"app_mute"), action (and optional off_action).
3. "widget" — Live tile with widget_kind ("cpu"|"ram"|"gpu"|"net"|"now_playing"|"clock").
4. "timer" — Countdown timer with duration_sec (integer seconds).
5. "folder" — Nested grid (slot "0" is auto Back) with folder: { "name": "...", "buttons": { "1": {...} } }.

VALID ACTION TYPES:
- hotkey: { "type": "hotkey", "keys": ["ctrl","shift","s"], "hold_ms": 45 }
- text: { "type": "text", "text": "Hello", "mode": "type"|"paste", "press_enter": true|false, "restore_clipboard": true }
- launch: { "type": "launch", "target": "https://... or C:\\\\Path\\\\App.exe", "args": "", "focus_if_running": true }
- multi_action: { "type": "multi_action", "steps": [{ "delay_ms": 100, "action": {...} }] }
- media: { "type": "media", "mode": "play_pause"|"next"|"prev"|"stop" }
- volume: { "type": "volume", "mode": "up"|"down"|"set"|"mute"|"unmute"|"toggle_mute", "step": 6, "level": 50 }
- mic: { "type": "mic", "mode": "toggle_mute"|"mute"|"unmute" }
- app_volume: { "type": "app_volume", "app": "Discord.exe"|"Spotify.exe"|"__active__", "mode": "up"|"down"|"set"|"toggle_mute", "step": 10 }
- audio_device: { "type": "audio_device", "mode": "cycle", "devices": [] }
- window: { "type": "window", "mode": "snap_left"|"snap_right"|"next_monitor"|"maximize"|"minimize"|"toggle_topmost"|"minimize_others" }
- display: { "type": "display", "mode": "monitors_off"|"toggle_dark_mode"|"display_extend"|"display_internal"|"display_external"|"display_clone" }
- system: { "type": "system", "mode": "lock_pc" }
- obs: { "type": "obs", "mode": "set_scene"|"toggle_record"|"toggle_stream"|"save_replay"|"toggle_replay"|"toggle_mute"|"toggle_source", "scene_name": "", "input_name": "", "source_name": "" }
- soundboard: { "type": "soundboard", "mode": "play"|"stop_all", "filename": "", "volume": 1.0 }
- webhook: { "type": "webhook", "url": "https://...", "method": "POST", "headers": {}, "body": "" }

VALID SVG ICONS:
mic, mic-off, volume-2, volume-1, volume-x, headphones, speaker, music, play, pause, square, skip-forward, skip-back, video, camera, radio, gamepad-2, message-square, bell, flame, zap, star, sparkles, heart, terminal, code, cpu, monitor, globe, lock, power, settings, keyboard, type, layers, webhook, home, folder, arrow-left, arrow-right, arrow-up, arrow-down, refresh-cw, sun, moon, clock, wifi, bookmark, clipboard, scissors, rocket (or emoji: { "type": "emoji", "value": "🚀" })

MY REQUEST (FILL THIS IN):
- App / Workflow: [e.g. Adobe Photoshop / Flight Simulator / Ableton Live / Excel]
- Grid Size: [e.g. 5x3 or 6x4]
- Number of Pages: [e.g. 1 or 2]
- Must-Have Buttons: [list specific shortcuts, timers, widgets, or toggles]`;

export function buildAiProfilePrompt({ app = '', grid = '5x3', pages = '1', details = '' } = {}) {
  const base = AI_PROFILE_PROMPT.split('MY REQUEST (FILL THIS IN):')[0].trimEnd();
  const appText = (app || '').trim() || '[Enter your program, game, or workflow]';
  const gridText = (grid || '').trim() || '5x3';
  const pagesText = (pages || '').trim() || '1';
  const detailsText = (details || '').trim() || 'Include the most useful everyday shortcuts, toggles, and controls for this program.';
  return `${base}

MY REQUEST:
- App / Workflow: ${appText}
- Grid Size: ${gridText}
- Number of Pages: ${pagesText}
- Must-Have Buttons & Notes: ${detailsText}`;
}

export const PRESET_PROFILES = [
  {
    key: 'productivity',
    name: 'Productivity & Windows',
    badge: 'r/productivity',
    grid: '5×3',
    description: 'Window snapping, multi-monitor move, always-on-top, snipping tool, clipboard history, plain-text paste, Pomodoro, and audio/mic controls.',
    build: () => ({
      id: makeId('prof'),
      name: 'Productivity',
      cols: 5,
      rows: 3,
      auto_switch_apps: [],
      pages: [
        {
          id: makeId('page'),
          name: 'Daily Work',
          buttons: {
            '0': actBtn('Snap Left', 'arrow-left', '#1e3a8a', { type: 'window', mode: 'snap_left' }),
            '1': actBtn('Snap Right', 'arrow-right', '#1e3a8a', { type: 'window', mode: 'snap_right' }),
            '2': actBtn('Maximize', 'monitor', '#1d4ed8', { type: 'window', mode: 'maximize' }),
            '3': actBtn('Next Monitor', 'layers', '#312e81', { type: 'window', mode: 'next_monitor' }),
            '4': actBtn('Pin On Top', 'star', '#4c1d95', { type: 'window', mode: 'toggle_topmost' }),
            '5': keyBtn('Screenshot', 'camera', '#0f766e', ['win', 'shift', 's']),
            '6': keyBtn('Clipboard', 'clipboard', '#0f766e', ['win', 'v']),
            '7': keyBtn('Plain Paste', 'type', '#065f46', ['ctrl', 'shift', 'v']),
            '8': keyBtn('Undo', 'arrow-left', '#27272a', ['ctrl', 'z']),
            '9': keyBtn('Redo', 'arrow-right', '#27272a', ['ctrl', 'y']),
            '10': toggleBtn('Mic Live', 'Mic Muted', 'mic', 'mic-off', '#14532d', '#991b1b', 'mic_mute', { type: 'mic', mode: 'toggle_mute' }),
            '11': actBtn('Switch Audio', 'headphones', '#1e293b', { type: 'audio_device', mode: 'cycle', devices: [] }),
            '12': timerBtn('Pomodoro', 1500, '#9a3412'),
            '13': actBtn('Dark / Light', 'moon', '#3730a3', { type: 'display', mode: 'toggle_dark_mode' }),
            '14': actBtn('Lock PC', 'lock', '#7f1d1d', { type: 'system', mode: 'lock_pc' }),
          },
        },
      ],
    }),
  },
  {
    key: 'wfh_meetings',
    name: 'WFH & Meetings (Teams / Zoom)',
    badge: 'MuteDeck Style',
    grid: '5×3',
    description: 'Global mic mute, Teams & Zoom mute/camera/hand/leave shortcuts, audio switcher, boss key (minimize others), clock, and quick BRB snippet.',
    build: () => ({
      id: makeId('prof'),
      name: 'Meetings (WFH)',
      cols: 5,
      rows: 3,
      auto_switch_apps: ['ms-teams.exe', 'Zoom.exe'],
      pages: [
        {
          id: makeId('page'),
          name: 'Call Controls',
          buttons: {
            '0': toggleBtn('Global Mic', 'Mic Muted', 'mic', 'mic-off', '#14532d', '#b91c1c', 'mic_mute', { type: 'mic', mode: 'toggle_mute' }),
            '1': keyBtn('Teams Mute', 'mic-off', '#312e81', ['ctrl', 'shift', 'm']),
            '2': keyBtn('Teams Cam', 'video', '#3730a3', ['ctrl', 'shift', 'o']),
            '3': keyBtn('Raise Hand', { type: 'emoji', value: '✋' }, '#854d0e', ['ctrl', 'shift', 'k']),
            '4': keyBtn('Leave Call', 'power', '#991b1b', ['ctrl', 'shift', 'h']),
            '5': keyBtn('Zoom Mute', 'mic', '#0369a1', ['alt', 'a']),
            '6': keyBtn('Zoom Video', 'video', '#0369a1', ['alt', 'v']),
            '7': toggleBtn('Audio On', 'Muted', 'volume-2', 'volume-x', '#1e3a5f', '#7f1d1d', 'master_mute', { type: 'volume', mode: 'toggle_mute' }),
            '8': actBtn('Headset / Spk', 'headphones', '#1e293b', { type: 'audio_device', mode: 'cycle', devices: [] }),
            '9': actBtn('Hide Others', 'layers', '#27272a', { type: 'window', mode: 'minimize_others' }),
            '10': widgetBtn('Clock', 'clock', '#172554'),
            '11': timerBtn('Meeting', 1800, '#9a3412'),
            '12': keyBtn('Snip Screen', 'camera', '#0f766e', ['win', 'shift', 's']),
            '13': actBtn('BRB Snippet', 'message-square', '#065f46', { type: 'text', text: 'In a meeting — will follow up shortly!', mode: 'paste', press_enter: false, restore_clipboard: true }),
            '14': actBtn('Lock PC', 'lock', '#7f1d1d', { type: 'system', mode: 'lock_pc' }),
          },
        },
      ],
    }),
  },
  {
    key: 'gaming_mixer',
    name: 'Gaming, Discord & Spotify Mixer',
    badge: 'r/streamdeckprofiles',
    grid: '5×3',
    description: 'Per-app Discord & Spotify volume mixer, live Now Playing & media transport, Discord mute/deafen, headset switcher, GPU/CPU telemetry, and clip saver.',
    build: () => ({
      id: makeId('prof'),
      name: 'Gaming & Audio',
      cols: 5,
      rows: 3,
      auto_switch_apps: ['Discord.exe'],
      pages: [
        {
          id: makeId('page'),
          name: 'Mixer & Media',
          buttons: {
            '0': toggleBtn('Mic Live', 'Mic Muted', 'mic', 'mic-off', '#14532d', '#991b1b', 'mic_mute', { type: 'mic', mode: 'toggle_mute' }),
            '1': keyBtn('Discord Mute', 'message-square', '#3730a3', ['ctrl', 'shift', 'm']),
            '2': keyBtn('Deafen', 'headphones', '#4c1d95', ['ctrl', 'shift', 'd']),
            '3': widgetBtn('GPU', 'gpu', '#172554'),
            '4': widgetBtn('CPU', 'cpu', '#1e1b4b'),
            '5': actBtn('Discord −', 'volume-1', '#312e81', { type: 'app_volume', app: 'Discord.exe', mode: 'down', step: 10 }),
            '6': actBtn('Discord +', 'volume-2', '#312e81', { type: 'app_volume', app: 'Discord.exe', mode: 'up', step: 10 }),
            '7': actBtn('Spotify −', 'volume-1', '#065f46', { type: 'app_volume', app: 'Spotify.exe', mode: 'down', step: 10 }),
            '8': actBtn('Spotify +', 'volume-2', '#065f46', { type: 'app_volume', app: 'Spotify.exe', mode: 'up', step: 10 }),
            '9': actBtn('Switch Output', 'speaker', '#1e293b', { type: 'audio_device', mode: 'cycle', devices: [] }),
            '10': actBtn('Prev Track', 'skip-back', '#18181b', { type: 'media', mode: 'prev' }),
            '11': widgetBtn('Now Playing', 'now_playing', '#0f766e'),
            '12': actBtn('Next Track', 'skip-forward', '#18181b', { type: 'media', mode: 'next' }),
            '13': keyBtn('Save Clip', 'bookmark', '#6d28d9', ['alt', 'f10']),
            '14': toggleBtn('Audio On', 'Muted', 'volume-2', 'volume-x', '#1e3a5f', '#7f1d1d', 'master_mute', { type: 'volume', mode: 'toggle_mute' }),
          },
        },
      ],
    }),
  },
  {
    key: 'developer',
    name: 'Developer & VS Code',
    badge: 'Coding Macros',
    grid: '5×3',
    description: 'Auto-switches on VS Code & Terminal: command palette, quick open, terminal toggle, debug controls, formatting, Git snippets, CPU/RAM monitor, and focus timer.',
    build: () => ({
      id: makeId('prof'),
      name: 'Developer',
      cols: 5,
      rows: 3,
      auto_switch_apps: ['Code.exe', 'WindowsTerminal.exe'],
      pages: [
        {
          id: makeId('page'),
          name: 'VS Code & Git',
          buttons: {
            '0': keyBtn('Cmd Palette', 'terminal', '#1e3a8a', ['ctrl', 'shift', 'p']),
            '1': keyBtn('Quick Open', 'code', '#1d4ed8', ['ctrl', 'p']),
            '2': keyBtn('Terminal', 'terminal', '#0f766e', ['ctrl', '`']),
            '3': keyBtn('Sidebar', 'layers', '#1e293b', ['ctrl', 'b']),
            '4': keyBtn('Format', 'sparkles', '#4c1d95', ['shift', 'alt', 'f']),
            '5': keyBtn('Run / Debug', 'play', '#166534', ['f5']),
            '6': keyBtn('Stop Debug', 'square', '#991b1b', ['shift', 'f5']),
            '7': keyBtn('Step Over', 'skip-forward', '#0369a1', ['f10']),
            '8': keyBtn('Comment', 'type', '#27272a', ['ctrl', '/']),
            '9': keyBtn('Find All', 'globe', '#312e81', ['ctrl', 'shift', 'f']),
            '10': actBtn('git status', 'terminal', '#1f2937', { type: 'text', text: 'git status', mode: 'paste', press_enter: true, restore_clipboard: true }),
            '11': actBtn('git pull', 'refresh-cw', '#1f2937', { type: 'text', text: 'git pull', mode: 'paste', press_enter: true, restore_clipboard: true }),
            '12': widgetBtn('CPU', 'cpu', '#172554'),
            '13': widgetBtn('RAM', 'ram', '#1e1b4b'),
            '14': timerBtn('Deep Work', 1500, '#9a3412'),
          },
        },
      ],
    }),
  },
  {
    key: 'video_editing',
    name: 'Video Editing (Premiere / Resolve)',
    badge: 'J-K-L & Cuts',
    grid: '5×3',
    description: 'J-K-L shuttle playback, razor/blade cut, ripple delete, timeline zoom, markers, snap toggle, quick save, and export.',
    build: () => ({
      id: makeId('prof'),
      name: 'Video Editing',
      cols: 5,
      rows: 3,
      auto_switch_apps: ['Adobe Premiere Pro.exe', 'Resolve.exe'],
      pages: [
        {
          id: makeId('page'),
          name: 'Timeline',
          buttons: {
            '0': keyBtn('Rewind (J)', 'skip-back', '#1e3a8a', ['j']),
            '1': keyBtn('Pause (K)', 'pause', '#1d4ed8', ['k']),
            '2': keyBtn('Forward (L)', 'skip-forward', '#1e3a8a', ['l']),
            '3': keyBtn('Razor / Cut', 'scissors', '#9a3412', ['c']),
            '4': keyBtn('Ripple Del', 'zap', '#991b1b', ['shift', 'delete']),
            '5': keyBtn('Select (V)', 'arrow-up', '#27272a', ['v']),
            '6': keyBtn('Zoom Out', 'volume-1', '#1e293b', ['-']),
            '7': keyBtn('Zoom In', 'volume-2', '#1e293b', ['=']),
            '8': keyBtn('Add Marker', 'bookmark', '#6d28d9', ['m']),
            '9': keyBtn('Toggle Snap', 'star', '#0f766e', ['s']),
            '10': keyBtn('Undo', 'arrow-left', '#27272a', ['ctrl', 'z']),
            '11': keyBtn('Redo', 'arrow-right', '#27272a', ['ctrl', 'shift', 'z']),
            '12': keyBtn('Save', 'clipboard', '#166534', ['ctrl', 's']),
            '13': keyBtn('Export', 'rocket', '#4c1d95', ['ctrl', 'm']),
            '14': toggleBtn('Audio On', 'Muted', 'volume-2', 'volume-x', '#1e3a5f', '#7f1d1d', 'master_mute', { type: 'volume', mode: 'toggle_mute' }),
          },
        },
      ],
    }),
  },
  {
    key: 'obs_studio',
    name: 'OBS Creator & Live Studio',
    badge: 'r/Twitch & OBS',
    grid: '5×3',
    description: 'Live Record, Stream, and Replay Buffer toggles, OBS mic mute, audio switcher, CPU/GPU/Net telemetry, Now Playing, Clock, and Stop All Sounds.',
    build: () => ({
      id: makeId('prof'),
      name: 'OBS Studio',
      cols: 5,
      rows: 3,
      auto_switch_apps: ['obs64.exe'],
      pages: [
        {
          id: makeId('page'),
          name: 'Broadcast',
          buttons: {
            '0': toggleBtn('Record', 'REC ●', 'camera', 'camera', '#27272a', '#dc2626', 'obs_record', { type: 'obs', mode: 'toggle_record' }),
            '1': toggleBtn('Stream', 'LIVE ●', 'radio', 'radio', '#27272a', '#dc2626', 'obs_stream', { type: 'obs', mode: 'toggle_stream' }),
            '2': actBtn('Save Replay', 'bookmark', '#6d28d9', { type: 'obs', mode: 'save_replay' }),
            '3': toggleBtn('Replay Buf', 'Buf ON', 'refresh-cw', 'refresh-cw', '#1e293b', '#0f766e', 'obs_replay', { type: 'obs', mode: 'toggle_replay' }),
            '4': toggleBtn('Mic Live', 'Mic Muted', 'mic', 'mic-off', '#14532d', '#991b1b', 'mic_mute', { type: 'mic', mode: 'toggle_mute' }),
            '5': toggleBtn('OBS Mic', 'OBS Muted', 'mic', 'mic-off', '#312e81', '#991b1b', 'obs_mute', { type: 'obs', mode: 'toggle_mute', input_name: 'Mic/Aux' }),
            '6': actBtn('Switch Audio', 'headphones', '#1e293b', { type: 'audio_device', mode: 'cycle', devices: [] }),
            '7': widgetBtn('CPU', 'cpu', '#172554'),
            '8': widgetBtn('GPU', 'gpu', '#1e1b4b'),
            '9': widgetBtn('Network', 'net', '#0f766e'),
            '10': widgetBtn('Now Playing', 'now_playing', '#065f46'),
            '11': widgetBtn('Clock', 'clock', '#1e293b'),
            '12': actBtn('Stop Sounds', 'square', '#7f1d1d', { type: 'soundboard', mode: 'stop_all' }),
            '13': actBtn('Monitors Off', 'moon', '#27272a', { type: 'display', mode: 'monitors_off' }),
            '14': actBtn('Lock PC', 'lock', '#7f1d1d', { type: 'system', mode: 'lock_pc' }),
          },
        },
      ],
    }),
  },
  {
    key: 'sim_racing',
    name: 'Sim Racing Button Box (GT3 / iRacing / ACC)',
    badge: 'r/simracing',
    grid: '6×4 · 2 Pages',
    description: '2-page cockpit button box: Ignition, Starter, Headlights, Flash, Rain Light, Wipers, Pit Limiter, TC/ABS/BB/Engine Map, MFD/F3 Relative, VR Recenter, Pit Macros & Chat.',
    build: () => ({
      id: makeId('prof'),
      name: 'Sim Racing',
      cols: 6,
      rows: 4,
      auto_switch_apps: [
        'AC2-Win64-Shipping.exe',
        'iRacingSim64DX11.exe',
        'acs.exe',
        'Le Mans Ultimate.exe',
        'AMS2AVX.exe',
        'rFactor2.exe',
      ],
      pages: [
        {
          id: makeId('page'),
          name: 'Cockpit & Car',
          buttons: {
            // Row 1: Engine, Lights & Weather
            '0': toggleBtn('IGNITION', 'IGN ON', 'power', 'power', '#7f1d1d', '#dc2626', 'custom', { type: 'hotkey', keys: ['shift', 'i'], hold_ms: 55 }),
            '1': keyBtn('STARTER', 'flame', '#b91c1c', ['s'], { action: { type: 'hotkey', keys: ['s'], hold_ms: 120 } }),
            '2': toggleBtn('LIGHTS', 'LIGHTS ON', 'sun', 'sun', '#1e293b', '#ca8a04', 'custom', { type: 'hotkey', keys: ['l'], hold_ms: 50 }),
            '3': keyBtn('FLASH', 'zap', '#854d0e', ['shift', 'l']),
            '4': toggleBtn('RAIN LIGHT', 'RAIN ON', 'radio', 'radio', '#1e293b', '#dc2626', 'custom', { type: 'hotkey', keys: ['ctrl', 'l'], hold_ms: 50 }),
            '5': toggleBtn('WIPERS', 'WIPERS ON', 'refresh-cw', 'refresh-cw', '#1e3a5f', '#0284c7', 'custom', { type: 'hotkey', keys: ['alt', 'w'], hold_ms: 50 }),
            // Row 2: Pit Limiter & Electronics (TC / ABS / Engine Map)
            '6': toggleBtn('PIT LIMIT', 'LIMIT ON', 'bell', 'bell', '#9a3412', '#16a34a', 'custom', { type: 'hotkey', keys: ['alt', 'l'], hold_ms: 55 }),
            '7': keyBtn('TC −', 'arrow-down', '#0369a1', ['ctrl', 'shift', 't']),
            '8': keyBtn('TC +', 'arrow-up', '#0284c7', ['shift', 't']),
            '9': keyBtn('ABS −', 'arrow-down', '#4c1d95', ['ctrl', 'shift', 'a']),
            '10': keyBtn('ABS +', 'arrow-up', '#6d28d9', ['shift', 'a']),
            '11': keyBtn('ENG MAP', 'settings', '#0f766e', ['shift', 'e']),
            // Row 3: Brake Bias, Black Box / MFD & Camera
            '12': keyBtn('BB − Rear', 'arrow-down', '#991b1b', ['ctrl', 'shift', 'b']),
            '13': keyBtn('BB + Front', 'arrow-up', '#dc2626', ['shift', 'b']),
            '14': keyBtn('RELATIVE', 'layers', '#1e3a8a', ['f3']),
            '15': keyBtn('CYCLE MFD', 'monitor', '#1d4ed8', ['insert']),
            '16': keyBtn('CAMERA', 'camera', '#27272a', ['f1']),
            '17': keyBtn('VR CENTER', 'globe', '#3730a3', ['ctrl', 'space']),
            // Row 4: Comms, Clip & Telemetry
            '18': toggleBtn('MIC LIVE', 'MIC MUTED', 'mic', 'mic-off', '#14532d', '#991b1b', 'mic_mute', { type: 'mic', mode: 'toggle_mute' }),
            '19': actBtn('Discord −', 'volume-1', '#312e81', { type: 'app_volume', app: 'Discord.exe', mode: 'down', step: 10 }),
            '20': actBtn('Discord +', 'volume-2', '#312e81', { type: 'app_volume', app: 'Discord.exe', mode: 'up', step: 10 }),
            '21': keyBtn('SAVE CLIP', 'bookmark', '#6d28d9', ['alt', 'f10']),
            '22': widgetBtn('GPU', 'gpu', '#172554'),
            '23': widgetBtn('CLOCK', 'clock', '#18181b'),
          },
        },
        {
          id: makeId('page'),
          name: 'Pit Stop & Chat',
          buttons: {
            // Row 1: Black Box / MFD D-Pad Navigation
            '0': keyBtn('BB UP', 'arrow-up', '#1e293b', ['up']),
            '1': keyBtn('BB DOWN', 'arrow-down', '#1e293b', ['down']),
            '2': keyBtn('BB −', 'arrow-left', '#1e293b', ['left']),
            '3': keyBtn('BB +', 'arrow-right', '#1e293b', ['right']),
            '4': keyBtn('CONFIRM', 'star', '#166534', ['enter']),
            '5': keyBtn('FUEL BOX', 'layers', '#1e3a8a', ['f4']),
            // Row 2: Pit Stop Strategy Macros (iRacing chat commands)
            '6': actBtn('CLEAR PIT', 'square', '#7f1d1d', { type: 'text', text: '#clear', mode: 'type', press_enter: true, restore_clipboard: true }),
            '7': actBtn('FAST REPAIR', 'zap', '#9a3412', { type: 'text', text: '#fr', mode: 'type', press_enter: true, restore_clipboard: true }),
            '8': actBtn('NO TIRES', 'scissors', '#3730a3', { type: 'text', text: '#cleartires', mode: 'type', press_enter: true, restore_clipboard: true }),
            '9': actBtn('ALL 4 TIRES', 'refresh-cw', '#0f766e', { type: 'text', text: '#lf #rf #lr #rr', mode: 'type', press_enter: true, restore_clipboard: true }),
            '10': actBtn('FUEL +10L', 'flame', '#854d0e', { type: 'text', text: '#fuel 10l', mode: 'type', press_enter: true, restore_clipboard: true }),
            '11': actBtn('FUEL +30L', 'flame', '#b45309', { type: 'text', text: '#fuel 30l', mode: 'type', press_enter: true, restore_clipboard: true }),
            // Row 3: Quick Race Chat Macros & Tow
            '12': actBtn('SORRY!', 'message-square', '#1f2937', { type: 'text', text: 'Sorry!', mode: 'type', press_enter: true, restore_clipboard: true }),
            '13': actBtn('THANKS!', 'heart', '#065f46', { type: 'text', text: 'Thanks!', mode: 'type', press_enter: true, restore_clipboard: true }),
            '14': actBtn('PASS LEFT', 'arrow-left', '#0369a1', { type: 'text', text: 'Pass Left', mode: 'type', press_enter: true, restore_clipboard: true }),
            '15': actBtn('PASS RIGHT', 'arrow-right', '#0369a1', { type: 'text', text: 'Pass Right', mode: 'type', press_enter: true, restore_clipboard: true }),
            '16': actBtn('PITTING IN', 'bell', '#9a3412', { type: 'text', text: 'Pitting In', mode: 'type', press_enter: true, restore_clipboard: true }),
            '17': keyBtn('TOW / ESC', 'power', '#991b1b', ['esc']),
            // Row 4: Endurance Stint Timer, Audio & Telemetry
            '18': timerBtn('STINT 45m', 2700, '#9a3412'),
            '19': toggleBtn('AUDIO ON', 'MUTED', 'volume-2', 'volume-x', '#1e3a5f', '#7f1d1d', 'master_mute', { type: 'volume', mode: 'toggle_mute' }),
            '20': actBtn('SWITCH OUT', 'headphones', '#1e293b', { type: 'audio_device', mode: 'cycle', devices: [] }),
            '21': widgetBtn('CPU', 'cpu', '#1e1b4b'),
            '22': actBtn('Spotify −', 'volume-1', '#065f46', { type: 'app_volume', app: 'Spotify.exe', mode: 'down', step: 10 }),
            '23': actBtn('Spotify +', 'volume-2', '#065f46', { type: 'app_volume', app: 'Spotify.exe', mode: 'up', step: 10 }),
          },
        },
      ],
    }),
  },
];
