"""
Tactil Local Windows Agent Entrypoint.
Displays LAN URL, 6-digit Pairing PIN, and scannable ASCII QR code on startup.
Supports optional --tray mode to run cleanly in the Windows system tray.
"""

from __future__ import annotations

import argparse
import os
import sys
import threading
import time
from pathlib import Path

import qrcode
import uvicorn

from backend import main as app_main
from backend.config_store import DATA_DIR, IS_FROZEN, RESOURCE_DIR
from backend.tray import create_deck_icon_image, run_tray_icon


def ensure_pwa_icons() -> None:
    """Generate crisp PWA Home Screen icons if not already present."""
    if IS_FROZEN:
        return
    icons_dir = RESOURCE_DIR / "frontend" / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        path = icons_dir / f"icon-{size}.png"
        if not path.exists():
            img = create_deck_icon_image(size)
            img.save(path, format="PNG")


def print_startup_banner(port: int, show_qr: bool = True) -> None:
    lan_ips = app_main.get_lan_ips()
    primary_ip = lan_ips[0]
    pin = app_main.store.get_pin()
    pair_url = f"http://{primary_ip}:{port}/?pin={pin}"

    print("\n" + "=" * 58)
    print("  Tactil — Local-Network Stream Deck for Windows")
    print("=" * 58)
    print(f"  Desktop Editor : http://localhost:{port}/editor")
    for ip in lan_ips:
        print(f"  LAN Deck URL   : http://{ip}:{port}")
    if show_qr:
        print(f"  Pairing PIN    : {pin}")
    else:
        print("  Pairing PIN    : (open Desktop Editor -> Pair Device to view)")
    print("  Access Scope   : Private LAN & Localhost ONLY")
    print("=" * 58)

    if show_qr:
        print("\n  Scan with iPad Camera to open & pair instantly:\n")
        qr = qrcode.QRCode(border=1)
        qr.add_data(pair_url)
        qr.make(fit=True)
        try:
            qr.print_ascii(invert=True)
        except Exception:
            qr.print_ascii(tty=False)
        print(f"\n  Pair URL: {pair_url}\n")


def _ensure_stdio() -> None:
    """When launched via pythonw.exe or windowed sidecar (no console), sys.stdout/stderr may be None."""
    if sys.stdout is None or sys.stderr is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        log_file = open(DATA_DIR / "agent.log", "a", encoding="utf-8", buffering=1)
        if sys.stdout is None:
            sys.stdout = log_file
        if sys.stderr is None:
            sys.stderr = log_file


def main() -> None:
    _ensure_stdio()
    parser = argparse.ArgumentParser(description="Run Tactil local Windows agent.")
    parser.add_argument("--port", type=int, default=int(os.environ.get("TACTIL_PORT") or os.environ.get("TACTIL_PORT") or "8420"), help="Port to listen on (default: 8420)")
    parser.add_argument("--host", default="0.0.0.0", help="Bind address (default: 0.0.0.0, LAN-only enforced by middleware)")
    parser.add_argument("--tray", action="store_true", help="Run in Windows system tray")
    parser.add_argument("--no-qr", action="store_true", help="Skip ASCII QR code in terminal")
    parser.add_argument("--safe-mode", action="store_true", help="Launch in Safe Mode (disables shell actions & auto-switch)")
    args = parser.parse_args()

    if args.safe_mode:
        os.environ["TACTIL_SAFE_MODE"] = "1"
        print("  [SAFE MODE] Shell actions and auto-switching disabled for diagnostics.")

    os.environ["TACTIL_PORT"] = str(args.port)
    app_main.SERVER_PORT = args.port

    ensure_pwa_icons()

    if not args.tray:
        print_startup_banner(args.port, show_qr=not args.no_qr)
        uvicorn.run(app_main.app, host=args.host, port=args.port, log_level="warning")
        return

    # Tray mode: run uvicorn server in a background thread
    config = uvicorn.Config(app_main.app, host=args.host, port=args.port, log_level="warning")
    server = uvicorn.Server(config)

    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    # Wait briefly for server socket bind
    time.sleep(0.4)

    def _shutdown() -> None:
        server.should_exit = True

    try:
        run_tray_icon(args.port, _shutdown)
    finally:
        server.should_exit = True
        server_thread.join(timeout=3)
        sys.exit(0)


if __name__ == "__main__":
    main()
