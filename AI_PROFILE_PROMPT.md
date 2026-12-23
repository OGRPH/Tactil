# Tactil — AI Profile Generator Prompt Template

Copy everything inside the prompt block below, paste it into **ChatGPT, Claude, Gemini**, or any AI assistant, fill in the **My Request** section at the bottom, and save the AI's JSON output as a `.json` file.

Then open **Tactil Desktop Editor → Import JSON → Add / Merge Profiles** to add it straight to your deck without overwriting your existing profiles!

---

```text
You are a Tactil Stream Deck profile generator for Windows.
Generate a single, 100% valid JSON object that can be imported directly into Tactil (Import JSON -> Add / Merge Profiles).

OUTPUT RULES:
- Output ONLY raw valid JSON (no markdown commentary before or after).
- Every button slot key inside `buttons` must be a string integer starting at `"0"` up to `"(cols * rows) - 1"`.
- Every `id` must be unique (`prof_...`, `page_...`, `btn_...`).
- Do NOT include `shell` actions unless I explicitly ask for PowerShell/CMD commands.
- Keep `cols * rows <= 500` and folder nesting depth <= 6.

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

VALID BUTTON TYPES (`button.type`):
1. "action" — Standard button running `button.action`.
2. "toggle" — Two-state button. Include:
   - "active_label": "Active Text"
   - "active_icon": { "type": "svg", "value": "mic-off" }
   - "active_color": "#dc2626"
   - "state_binding": one of "custom", "mic_mute", "master_mute", "obs_record", "obs_stream", "obs_replay", "obs_scene", "obs_mute", "app_mute"
   - "action": { ... } (and optional "off_action" for "custom" toggles)
3. "widget" — Live telemetry/clock/media tile. Include:
   - "widget_kind": one of "cpu", "ram", "gpu", "net", "now_playing", "clock"
4. "timer" — Countdown / Pomodoro / Stint timer. Include:
   - "duration_sec": integer seconds (e.g. 300, 900, 1500, 2700)
5. "folder" — Nested grid (slot "0" is automatically Back). Include:
   - "folder": { "name": "Folder Name", "buttons": { "1": { ... }, "2": { ... } } }

VALID ACTION TYPES (`action.type`):
- Hotkey:        { "type": "hotkey", "keys": ["ctrl", "shift", "s"], "hold_ms": 45 }
  Valid keys: "ctrl", "shift", "alt", "win", "a"-"z", "0"-"9", "f1"-"f24", "enter", "esc", "tab", "space", "backspace", "delete", "insert", "home", "end", "pageup", "pagedown", "up", "down", "left", "right", "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/", "`"
- Text / Type:   { "type": "text", "text": "Hello", "mode": "type" | "paste", "press_enter": true | false, "restore_clipboard": true }
- Launch / Focus:{ "type": "launch", "target": "https://example.com or C:\\Path\\App.exe", "args": "", "focus_if_running": true }
- Multi-Action:  { "type": "multi_action", "steps": [{ "delay_ms": 100, "action": { ... } }] }
- Media:         { "type": "media", "mode": "play_pause" | "next" | "prev" | "stop" }
- Master Volume: { "type": "volume", "mode": "up" | "down" | "set" | "mute" | "unmute" | "toggle_mute", "step": 6, "level": 50 }
- Mic Mute:      { "type": "mic", "mode": "toggle_mute" | "mute" | "unmute" }
- App Volume:    { "type": "app_volume", "app": "Discord.exe" | "Spotify.exe" | "__active__", "mode": "up" | "down" | "set" | "toggle_mute", "step": 10 }
- Audio Device:  { "type": "audio_device", "mode": "cycle", "devices": [] }
- Window Mgr:    { "type": "window", "mode": "snap_left" | "snap_right" | "next_monitor" | "maximize" | "minimize" | "toggle_topmost" | "minimize_others" }
- Display:       { "type": "display", "mode": "monitors_off" | "toggle_dark_mode" | "display_extend" | "display_internal" | "display_external" | "display_clone" }
- System:        { "type": "system", "mode": "lock_pc" }
- OBS Studio:    { "type": "obs", "mode": "set_scene" | "toggle_record" | "toggle_stream" | "save_replay" | "toggle_replay" | "toggle_mute" | "toggle_source", "scene_name": "", "input_name": "", "source_name": "" }
- Soundboard:    { "type": "soundboard", "mode": "play" | "stop_all", "filename": "", "volume": 1.0 }
- Webhook:       { "type": "webhook", "url": "https://...", "method": "POST", "headers": {}, "body": "" }

VALID SVG ICON NAMES (`icon: { "type": "svg", "value": "<name>" }`):
mic, mic-off, volume-2, volume-1, volume-x, headphones, speaker, music,
play, pause, square, skip-forward, skip-back, video, camera, radio,
gamepad-2, message-square, bell, flame, zap, star, sparkles, heart,
terminal, code, cpu, monitor, globe, lock, power, settings, keyboard, type, layers, webhook,
home, folder, arrow-left, arrow-right, arrow-up, arrow-down, refresh-cw,
sun, moon, clock, wifi, bookmark, clipboard, scissors, rocket
(Or use emoji: { "type": "emoji", "value": "🚀" })

RECOMMENDED DARK TILE COLORS:
#18181b, #1f2937, #1e293b, #312e81, #3730a3, #4c1d95, #6d28d9, #7c3aed,
#1e3a8a, #0369a1, #0f766e, #065f46, #14532d, #166534, #854d0e, #9a3412,
#7c2d12, #991b1b, #b91c1c, #dc2626, #9d174d, #3b0764

---
MY REQUEST (FILL THIS IN):
- App / Workflow: [e.g. Adobe Photoshop photo editing / Flight Simulator / Ableton Live / Excel modeling]
- Grid Size: [e.g. 5x3 or 6x4]
- Number of Pages: [e.g. 1 or 2]
- Must-Have Buttons: [list specific shortcuts, timers, widgets, or toggles you want]
```
