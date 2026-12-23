# Changelog

## v1.0.0 — Initial Tactil Release

### Core Deck & Touch Experience
- **Adaptive Multi-Device Touch Deck (PWA):** Automatically fits grid dimensions to any tablet, phone, or secondary monitor with iOS-style 1:1 horizontal page swipe and rubber-band resistance.
- **Unlimited Custom Grid & Appearance:** Unlimited rows/columns, multi-cell tile spans (`2×1`, `1×2`, `2×2`), custom tile radius/gap/background, full-bleed cover icons, native Windows `.exe`/`.lnk` icon extractor, and live UI Theme Switcher (`Liquid Glass`, `Obsidian`, `Frosted Light`).
- **Desktop Editor Power-User UX:** Right-click context menus, inline rename, iOS Home Screen–style live FLIP drag-and-drop rearrange, 50-step Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), and `Ctrl+K` Command Palette with jump-to-key spotlight highlight.
- **Community Presets & AI JSON Generator:** 7 built-in presets (including 2-page Sim Racing Button Box & Futures Trading Deck), Merge/Replace JSON Import, and 1-click `✨ Copy AI Prompt`.

### Audio, Workflows, Templates & Git-Friendly Sync
- **Native Audio Routing & Soundboard:** Per-key output device selection, linear fade-in/fade-out, target-app audio ducking with automatic restore, and graceful hot-plug/disconnect fallback with non-blocking UI warnings.
- **Visual DAG Workflow Engine & Dry-Run Debugger:** Static cycle validation, `if/else` branching, local/global variables, bounded loops, delays, timeout & error policies, and a Dry-Run Debugger that highlights executed branches without side effects.
- **Reusable Key Templates, Bulk Edit & Persistent Global Dock Bar:** Inherited style templates with override badges & 1-click reset, `Shift/Ctrl+Click` Bulk Edit, and a pinned Global Dock Bar across profiles.
- **Git-Friendly YAML Workspace & Rollback:** Continuous deterministic YAML mirror in `data/workspace/`, atomic snapshots, visual diff viewer, and 1-click rollback.
- **Context Lock & Visibility-Aware Telemetry:** Padlock toggle on the Touch Deck to pause profile auto-switching, plus automatic telemetry polling pause when no clients are visible.

### Sandboxed Plugins, Multi-Host & Security
- **Sandboxed Plugin Runtime:** Isolated child-process JSON-RPC workers with Windows Job Object memory caps, declared permission scopes, API compatibility badges, heartbeat latency, and automatic crash quarantine.
- **Multi-Host Switching & Hardware/Encoder Abstraction:** Multi-Host Registry with active-host accent border on the Touch Deck, Protocol v2 capability handshake, and `Rotary Encoder / Dial` tiles that degrade cleanly to `− / Tap / +` touch controls.
- **Security Hardening & Diagnostics:** Windows DPAPI Secrets Vault (`{{secret:name}}`), LAN-only IP filtering, CSRF/Origin enforcement, PIN rate limiting, `HttpOnly; SameSite=Strict` cookies, TLS 1.2+ enforcement, `--safe-mode`, rolling `p50`/`p95` latency metrics, redacted diagnostics bundle export, and built-in GitHub updater.
