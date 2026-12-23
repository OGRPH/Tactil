# Tactil — Self-Hosted Stream Deck for Any Device & Windows

A lightweight, near-zero-latency, local-network Stream Deck alternative that runs full-screen on **any phone, tablet, or browser (iOS, iPadOS, Android, Desktop PWA)** and controls your **Windows PC** via native Win32 APIs and WebSockets.

<p align="center">
  <img src="docs/media/editor-liquid-glass.png" alt="Tactil Desktop Editor — Liquid Glass Theme" width="100%" />
</p>

## Live Demos & Screenshots

### Theme Switcher (`Liquid Glass` · `Obsidian` · `Frosted Light`)
<p align="center">
  <img src="docs/media/demo-themes.gif" alt="Switching between Liquid Glass, Obsidian, and Frosted Light themes" width="90%" />
</p>

### iOS-Style Live Reflow Drag & Drop
<p align="center">
  <img src="docs/media/demo-drag-reflow.gif" alt="Live drag-and-drop tile rearranging with iOS-style reflow" width="90%" />
</p>

### Multi-Page Touch Deck & Instant Profile Switching
<p align="center">
  <img src="docs/media/demo-deck-tablet.gif" alt="Tablet touch deck swiping between pages and switching profiles" width="85%" />
</p>

### Responsive Touch Deck (Tablet & Phone)
| Tablet Landscape (iPad / Android) | Phone Portrait (Auto-Refit Grid) |
| :---: | :---: |
| <img src="docs/media/deck-tablet-landscape.png" alt="Tactil Tablet Landscape Deck with live CPU/GPU/Network telemetry" width="560" /> | <img src="docs/media/deck-phone-portrait.png" alt="Tactil Phone Portrait Deck auto-refitted grid" width="240" /> |

### Desktop Editor, Community Presets & Instant QR Pairing
| Obsidian Theme | `★ Presets` Gallery | Pair Device (QR + PIN) |
| :---: | :---: | :---: |
| <img src="docs/media/editor-obsidian.png" alt="Tactil Desktop Editor — Obsidian Theme" width="300" /> | <img src="docs/media/editor-presets.png" alt="Tactil Community Preset Profiles" width="300" /> | <img src="docs/media/editor-qr-pairing.png" alt="Tactil QR Code & 6-Digit PIN Pairing Modal" width="300" /> |

## Key Features
- **Works on Any Screen Size:** Automatically detects your device's screen size and orientation (phone, tablet, mini display, or desktop), refits the grid so buttons always fit comfortably, and supports smooth vertical scrolling for ultra-dense unlimited grids.
- **iOS-Style Swiping & Rearranging:** Smooth 1:1 finger-tracking horizontal page swiping with rubber-band overscroll on your device, plus iOS Home Screen–style live reflow drag-and-drop (with gentle jiggle and spring settle) in the Desktop Editor.
- **Hardened LAN-Only Security:** Strictly restricted to private LAN/loopback IPs with Host/Origin/CSRF protection, 6-digit PIN + QR pairing with per-IP brute-force lockout, `HttpOnly; SameSite=Strict` cookies, localhost-only config/upload administration, sandboxed uploads, and redacted OBS credentials.
- **Unlimited Grid & Custom App Icons:** Unlimited columns/rows, multi-cell tile spans (`2×1`, `1×2`, `2×2`, or custom `W×H`), deck background/gap/radius customization, full-bleed cover artwork, and a built-in **Windows App Icons** extractor that pulls real icons directly from running apps or Start Menu shortcuts (`.exe`/`.lnk`/`.ico`).
- **Community Preset Profiles (`★ Presets`):** One-click preset gallery curated from Reddit (`r/elgato`, `r/streamdeckprofiles`, `r/productivity`) — Productivity & Window Manager, WFH Meetings (Teams/Zoom), Gaming & Discord/Spotify Mixer, Developer & VS Code, Video Editing (Premiere/Resolve), and OBS Live Studio.
- **Full Windows Action Suite:**
  - Hardware scan-code hotkeys (`SendInput` + `F1–F24` for conflict-free Discord/game bindings) & Multi-Action macros
  - Per-app audio mixer (e.g., Discord/Spotify volume), master volume/mic mute toggles, & instant audio output device switching
  - Live telemetry tiles (CPU, RAM, NVIDIA GPU load/temp, Network Mbps, Windows Now Playing, Clock, & Pomodoro/Countdown timers)
  - Built-in Soundboard audio clip player (`.mp3`, `.wav`, `.ogg`, `.flac`) with per-device routing (e.g., VB-Cable)
  - OBS Studio WebSocket v5 integration (scenes, record, stream, replay buffer, source/mic toggles)
  - Window Manager (snap left/right, maximize, next monitor, always-on-top, minimize others), Display/Dark Mode controls, Text snippets, App Launcher, PowerShell/CMD scripts, & local HTTP webhooks
- **Desktop Deck Editor (`/editor`):** Right-click context menus on profiles, page tabs, and tiles (inline rename, duplicate, reorder, copy/paste, clear/delete), live "Test" button, Open Deck preview toggle, and JSON Import/Export backup (with safety warning for imported executable actions).

---

## Quick Start (Windows)

### One-Click Install (Recommended)
1. Clone or download this repository:
   ```powershell
   git clone https://github.com/OGRPH/Tactil.git
   cd Tactil
   ```
2. Double-click **`install.bat`** (or run `.\scripts\install.ps1` in PowerShell).

The installer automatically:
- Checks for **Python 3.10+** (and offers to install it via `winget` if missing)
- Creates `.venv\`, installs dependencies from `requirements.txt`, and generates PWA icons
- Prompts once to add the **Private-LAN Windows Firewall rule** (TCP `8420`, `LocalSubnet` only)
- Optionally builds the native **`Tactil.exe`** desktop app if Rust (`cargo`) is installed
- Offers to add **Desktop** and **Windows Startup** shortcuts, then launches Tactil

---

### Manual Setup (Alternative)
```powershell
# 1. Create virtual environment & install Python dependencies
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1

# 2. Allow Private-Network LAN access (TCP 8420, LocalSubnet only)
powershell -ExecutionPolicy Bypass -File .\scripts\install_firewall.ps1

# 3. (Optional) Build the native Rust/Tauri desktop app (requires Rust/Cargo)
powershell -ExecutionPolicy Bypass -File .\scripts\build_desktop.ps1
```
> **Note:** Make sure your Windows Wi-Fi/Ethernet network profile is set to **Private** (*Settings → Network & internet → Properties → Private network*).

### Running Tactil
- **Native Desktop App (`Tactil.exe`):** Double-click `Tactil.exe` to open the Desktop Editor natively and minimize cleanly to the Windows System Tray.
- **System Tray Mode (no Rust required):** Double-click `start_tray.vbs` (or run `.\.venv\Scripts\python.exe run.py --tray`).
- **Terminal Mode:** Double-click `start.bat` (shows LAN URL, PIN, & scannable QR code) and open `http://localhost:8420/editor`.
- **Auto-Start with Windows (Optional):** Run `.\scripts\install_startup.ps1`.

---

## Pair Any Phone or Tablet (Full-Screen PWA)
1. Ensure your phone/tablet and Windows PC are on the **same Wi-Fi network**.
2. In the Desktop Editor, click **Pair Device (QR)** and scan the QR code (or open the shown LAN URL in Safari/Chrome and enter the 6-digit PIN).
3. Tap **Share → Add to Home Screen** (iOS/iPadOS) or **Menu → Install app / Add to Home screen** (Android) for a native full-screen app experience.

---

## Tips for Discord Soundboard & Games
- **Avoid conflicts using `F13–F24`:** In the Hotkey Recorder, bind shortcuts like `CTRL + ALT + F13` through `F24`. In Discord (*User Settings → Keybinds*), click **Record Keybind**, then click **▶ Test** in Tactil's Editor to register it cleanly.
- **Elevated / Admin games:** If a game runs as Administrator, Windows UIPI blocks `SendInput` from non-elevated apps. Run `start.bat` as Administrator if needed.

---

## Configuration & Backup
- Deck layouts are stored locally in `data/config.json`, custom icons in `data/uploads/`, and soundboard clips in `data/sounds/` (all excluded from Git).
- Use **Export JSON** / **Import JSON** (with **Add / Merge** or **Replace All**) in `/editor` to back up or share profiles.
- Want an AI (ChatGPT, Claude, Gemini) to generate a custom profile for any app or game? Use **[AI_PROFILE_PROMPT.md](AI_PROFILE_PROMPT.md)** or click **★ Presets → ✨ Copy AI Prompt** in the Desktop Editor!
- Change the default port (`8420`) with `python run.py --port 9000` (update the firewall rule port to match).

## License
MIT — see [LICENSE](LICENSE).
