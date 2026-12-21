# Changelog

All notable changes to **GlassDeck** are documented in this file.

## [1.1.0] — 2026-12-21

### Added
- **Built-In GitHub Update Checker & 1-Click Pull (`Updates` modal):**
  - Checks `neekzki/GlassDeck` releases and `main` branch commits over TLS 1.2+.
  - Pulls updates via `git pull --ff-only` (for Git clones) or safe whitelisted ZIP extraction (for ZIP installs) while preserving `data/` and `.venv/`.
  - Automatically installs updated Python dependencies if `requirements.txt` changed.
  - Restricted strictly to `localhost_only` + CSRF header enforcement (`X-GlassDeck-Request: 1`).

### Security & Build Hardening
- **Native Binary Hardening (`GlassDeck.exe`):**
  - Enabled Windows Control Flow Guard (`-C control-flow-guard`, `/GUARD:CF`) alongside `/NXCOMPAT` (DEP), `/DYNAMICBASE` (ASLR), and `/HIGHENTROPYVA` (64-bit ASLR).
  - Enabled `panic = "abort"` in `[profile.release]` (reduced binary size from 6.66 MB to 3.50 MB) and `--remap-path-prefix` in `scripts/build_desktop.ps1` to strip local build paths.
- **Desktop Launcher Hardening (`desktop/src/main.rs`):**
  - Removed unqualified `python.exe` `PATH` fallback; now strictly launches the canonicalized `.venv\Scripts\python.exe` inside the project root and enforces `port >= 1024`.
- **TLS 1.2+ Enforcement (`backend/actions.py`):**
  - Explicitly enforced `ssl.TLSVersion.TLSv1_2` minimum on outbound HTTPS webhook requests.

## [1.0.0] — 2026-12-20

### Initial Release
- Self-hosted, LAN-only Stream Deck alternative for Windows & any phone/tablet browser (PWA).
- Adaptive screen-size grid fitting, unlimited grids & multi-cell tile spans, and iOS-style 1:1 horizontal page swiping with rubber-band overscroll.
- Desktop Editor (`GlassDeck.exe` / `/editor`) with iOS Home Screen–style live reflow drag-and-drop, right-click context menus, native Windows App Icon extraction, and 6 curated community preset profiles (`★ Presets`).
- One-click Windows installer (`install.bat`) and hardened LAN-only security (Host/Origin/CSRF protection, PIN lockout, `HttpOnly; SameSite=Strict` cookies, sandboxed uploads, OBS password redaction, and strict CSP).
