# Changelog

All notable changes to **GlassDeck** are documented in this file.

## [1.1.0] — 2026-12-21

### Added
- **Standalone Windows Installer (`GlassDeck_1.1.0_x64-setup.exe`):**
  - Bundled the Python FastAPI backend + `frontend/` into a self-contained PyInstaller sidecar (`glassdeck-agent.exe`) packaged inside a Tauri v2 NSIS `.exe` installer (`scripts/build_installer.ps1`) — zero Python, Git, or repo files required on the target PC.
  - Stores user configs, tokens, custom icons, and sound clips in `%LOCALAPPDATA%\GlassDeck\data\` in standalone mode so upgrades never wipe user layouts.
- **Built-In GitHub Update Checker & 1-Click Pull (`Updates` modal):**
  - Checks `neekzki/GlassDeck` releases and `main` branch commits over TLS 1.2+.
  - Pulls updates via `git pull --ff-only` (for Git clones) or safe whitelisted ZIP extraction (for ZIP installs) while preserving `data/` and `.venv/`, and directs standalone installer users to the latest GitHub Release `.exe`.
  - Automatically installs updated Python dependencies if `requirements.txt` changed.
  - Restricted strictly to `localhost_only` + CSRF header enforcement (`X-GlassDeck-Request: 1`).

### Security & Binary Hardening (Verified)
- **Native Binary Hardening (`GlassDeck.exe`):**
  - Enabled Windows Control Flow Guard (`-C control-flow-guard`, `/GUARD:CF`) alongside `/NXCOMPAT` (DEP), `/DYNAMICBASE` (ASLR), and `/HIGHENTROPYVA` (64-bit ASLR) — verified `DllCharacteristics = 0xc160`.
  - Enabled `panic = "abort"` in `[profile.release]` (reduced binary size from 6.66 MB to 3.50 MB) and `--remap-path-prefix` in `scripts/build_desktop.ps1` / `scripts/build_installer.ps1` to strip embedded local build paths.
- **Desktop Launcher Hardening (`desktop/src/main.rs`):**
  - Supports bundled `glassdeck-agent.exe` sidecar first, and in dev mode strictly launches canonicalized `.venv\Scripts\python.exe` inside the project root (removed unqualified `PATH` fallback) with `port >= 1024`.
- **TLS 1.2+ & Full Security Audit Verification:**
  - Explicitly enforced `ssl.TLSVersion.TLSv1_2` minimum on outbound HTTPS webhook requests (`backend/actions.py`) and GitHub update checks (`backend/updater.py`).
  - Verified 18 automated security assertions (LAN-only filtering, Host/Origin/CSRF enforcement, PIN brute-force lockout, `HttpOnly; SameSite=Strict` cookies, localhost-only admin/write endpoints, SVG XSS/XXE & UNC path blocking, OBS password redaction, SSRF/macro-recursion guards, and strict CSP).

## [1.0.0] — 2026-12-20

### Initial Release
- Self-hosted, LAN-only Stream Deck alternative for Windows & any phone/tablet browser (PWA).
- Adaptive screen-size grid fitting, unlimited grids & multi-cell tile spans, and iOS-style 1:1 horizontal page swiping with rubber-band overscroll.
- Desktop Editor (`GlassDeck.exe` / `/editor`) with iOS Home Screen–style live reflow drag-and-drop, right-click context menus, native Windows App Icon extraction, and 6 curated community preset profiles (`★ Presets`).
- One-click Windows installer (`install.bat`) and hardened LAN-only security (Host/Origin/CSRF protection, PIN lockout, `HttpOnly; SameSite=Strict` cookies, sandboxed uploads, OBS password redaction, and strict CSP).
