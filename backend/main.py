"""
FastAPI backend for Tactil:
- Strict LAN-only IP filtering (RFC1918 + loopback + link-local)
- Pairing PIN & session token authentication (localhost desktop editor auto-trusted)
- Ultra-low-latency WebSocket hub for button triggers & real-time Windows state sync
- REST API for Deck Editor, icon uploads, audio device listing, and live action testing
"""

from __future__ import annotations

import asyncio
import base64
import io
import ipaddress
import logging
import os
import re
import socket
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional, Set
from urllib.parse import urlparse

import qrcode
from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend import now_playing, updater, win_audio, win_window
from backend.actions import ActionExecutor
from backend.config_store import BASE_DIR, DATA_DIR, RESOURCE_DIR, UPLOADS_DIR, ConfigStore
from backend.obs_client import obs_client
from backend.plugin_runtime import PluginSupervisor
from backend.soundboard import ALLOWED_AUDIO_EXTS, MAX_AUDIO_BYTES, SOUNDS_DIR, soundboard
from backend.sys_monitor import sys_monitor
from backend.vault import vault

logger = logging.getLogger("tactil")

FRONTEND_DIR = RESOURCE_DIR / "frontend"
ALLOWED_UPLOAD_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_CONFIG_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_JSON_BODY_BYTES = 64 * 1024  # 64 KB
MAX_REMOTE_WS_CLIENTS = 16
WS_MAX_MSG_BYTES = 16 * 1024  # 16 KB
WS_MAX_MSGS_PER_SEC = 30
PAIR_MAX_ATTEMPTS = 5
PAIR_WINDOW_SEC = 15 * 60
PAIR_LOCKOUT_SEC = 15 * 60

_pair_failures: Dict[str, List[float]] = {}
_pair_lockouts: Dict[str, float] = {}

_SVG_DANGEROUS_RE = re.compile(
    r"(<\s*script\b|on[a-z]+\s*=|javascript\s*:|data\s*:\s*text/html|<!\s*(DOCTYPE|ENTITY)\b|<\s*(foreignObject|iframe|object|embed|animate|set|use)\b)",
    re.IGNORECASE,
)

CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https: http:; "
    "connect-src 'self' ws: wss:; "
    "font-src 'self' data:; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'"
)

store = ConfigStore()
executor = ActionExecutor()

# Runtime server port (set by run.py)
SERVER_PORT = int(os.environ.get("TACTIL_PORT") or os.environ.get("TACTIL_PORT") or "8420")


ALLOWED_LAN_NETWORKS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
)


def is_local_or_lan_ip(host: Optional[str]) -> bool:
    """Allow only loopback, RFC1918 private LAN, and link-local IP addresses."""
    if not host:
        return False
    cleaned = host.strip()
    if cleaned.startswith("::ffff:"):
        cleaned = cleaned[7:]
    try:
        ip = ipaddress.ip_address(cleaned)
        return any(ip in net for net in ALLOWED_LAN_NETWORKS)
    except ValueError:
        return False


def is_loopback_ip(host: Optional[str]) -> bool:
    if not host:
        return False
    cleaned = host.strip()
    if cleaned.startswith("::ffff:"):
        cleaned = cleaned[7:]
    try:
        return ipaddress.ip_address(cleaned).is_loopback
    except ValueError:
        return False


def _extract_hostname(host_or_url: str) -> str:
    raw = (host_or_url or "").strip()
    if not raw:
        return ""
    if "://" in raw:
        parsed = urlparse(raw)
        return (parsed.hostname or "").lower()
    # Handle [::1]:8420 or 127.0.0.1:8420 or localhost
    if raw.startswith("["):
        end = raw.find("]")
        return raw[1:end].lower() if end > 0 else raw.lower()
    return raw.split(":")[0].lower()


def is_allowed_host(host_header: Optional[str]) -> bool:
    """Prevent DNS rebinding by allowing only localhost or private LAN IP Host headers."""
    hostname = _extract_hostname(host_header or "")
    if not hostname:
        return False
    if hostname == "localhost":
        return True
    return is_local_or_lan_ip(hostname)


def is_allowed_origin(origin_header: Optional[str]) -> bool:
    """Reject cross-origin requests from arbitrary external websites."""
    if not origin_header:
        return True
    parsed = urlparse(origin_header.strip())
    if parsed.scheme not in ("http", "https"):
        return False
    hostname = (parsed.hostname or "").lower()
    if hostname != "localhost" and not is_local_or_lan_ip(hostname):
        return False
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    return port == SERVER_PORT


def _check_pair_rate_limit(client_ip: str) -> Optional[int]:
    """Return remaining lockout seconds if IP is rate-limited, else None."""
    now = time.monotonic()
    locked_until = _pair_lockouts.get(client_ip, 0.0)
    if locked_until > now:
        return int(locked_until - now) + 1
    if locked_until:
        _pair_lockouts.pop(client_ip, None)
    return None


def _record_pair_failure(client_ip: str) -> None:
    now = time.monotonic()
    attempts = [ts for ts in _pair_failures.get(client_ip, []) if now - ts < PAIR_WINDOW_SEC]
    attempts.append(now)
    _pair_failures[client_ip] = attempts
    if len(attempts) >= PAIR_MAX_ATTEMPTS:
        _pair_lockouts[client_ip] = now + PAIR_LOCKOUT_SEC
        _pair_failures.pop(client_ip, None)


def _clear_pair_failures(client_ip: str) -> None:
    _pair_failures.pop(client_ip, None)
    _pair_lockouts.pop(client_ip, None)


async def _read_upload_limited(file: UploadFile, max_bytes: int) -> bytes:
    """Stream-read an upload in chunks and abort immediately if it exceeds max_bytes."""
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await file.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"File too large (max {max_bytes // (1024 * 1024)} MB)")
        chunks.append(chunk)
    return b"".join(chunks)


async def _read_json_body(request: Request, max_bytes: int = MAX_JSON_BODY_BYTES, allow_empty: bool = False) -> Dict[str, Any]:
    """Read and parse a JSON object body with strict size and format validation."""
    import json as _json

    raw = await request.body()
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail="Request payload too large")
    if not raw.strip():
        if allow_empty:
            return {}
        raise HTTPException(status_code=400, detail="Empty JSON payload")
    try:
        parsed = _json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail="JSON payload must be an object")
    return parsed


def get_lan_ips() -> List[str]:
    """Discover local private IPv4 addresses suitable for iPad LAN access."""
    ips: List[str] = []
    # Preferred: default outbound route IP
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.168.1.1", 80))
            primary = s.getsockname()[0]
            if primary and is_local_or_lan_ip(primary) and not primary.startswith("127."):
                ips.append(primary)
    except Exception:
        pass

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if ip not in ips and is_local_or_lan_ip(ip) and not ip.startswith("127.") and not ip.startswith("169.254."):
                ips.append(ip)
    except Exception:
        pass

    return ips or ["127.0.0.1"]


def make_qr_data_url(text: str) -> str:
    """Render a crisp PNG QR code as a base64 data URL."""
    qr = qrcode.QRCode(border=2, box_size=8)
    qr.add_data(text)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


class ConnectionHub:
    """Manages active WebSocket clients and broadcasts live state/config updates."""

    def __init__(self) -> None:
        self.clients: Set[WebSocket] = set()
        self.client_is_loopback: Dict[WebSocket, bool] = {}
        self.client_visible: Dict[WebSocket, bool] = {}
        self.client_caps: Dict[WebSocket, Dict[str, Any]] = {}
        self.last_audio: Dict[str, Any] = {}
        self.last_sessions: List[Dict[str, Any]] = []
        self.last_now_playing: Dict[str, Any] = {}
        self.last_metrics: Dict[str, Any] = {}
        self.last_foreground: Dict[str, Any] = {}
        self.auto_switched_profile: Optional[str] = None
        self.last_matched_process: str = ""

    async def connect(self, ws: WebSocket, is_loopback: bool = False) -> None:
        await ws.accept()
        self.clients.add(ws)
        self.client_is_loopback[ws] = is_loopback
        self.client_visible[ws] = True

    def disconnect(self, ws: WebSocket) -> None:
        self.clients.discard(ws)
        self.client_is_loopback.pop(ws, None)
        self.client_visible.pop(ws, None)
        self.client_caps.pop(ws, None)

    def has_visible_client(self) -> bool:
        return any(self.client_visible.get(ws, True) for ws in self.clients)

    async def disconnect_remote_clients(self, code: int = 4401, reason: str = "Revoked") -> None:
        for ws in list(self.clients):
            if not self.client_is_loopback.get(ws, False):
                try:
                    await ws.close(code=code, reason=reason)
                except Exception:
                    pass
                self.disconnect(ws)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        dead: List[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def broadcast_obs(self, obs_state: Dict[str, Any]) -> None:
        if self.clients:
            await self.broadcast({"type": "obs_update", "obs": obs_state})

    async def poll_loop(self) -> None:
        """Poll Windows audio, per-app sessions, SMTC Now Playing, telemetry, timers & foreground app."""
        tick = 0
        while True:
            try:
                # Pause expensive GPU/SMTC/audio polling when no deck client is visible
                if not self.clients or not self.has_visible_client():
                    await asyncio.sleep(1.0)
                    continue

                tick += 1
                audio = await asyncio.to_thread(win_audio.get_audio_state)
                fg = await asyncio.to_thread(win_window.get_foreground_app)

                # Poll sessions, Now Playing, and system telemetry every 2nd tick (~1.2s)
                sessions = self.last_sessions
                np_info = self.last_now_playing
                metrics = self.last_metrics
                if tick % 2 == 1:
                    sessions = await asyncio.to_thread(win_audio.list_audio_sessions)
                    np_info = await now_playing.get_now_playing()
                    metrics = await asyncio.to_thread(sys_monitor.snapshot)

                timers = executor.get_timer_states()
                has_active_timer = any(t.get("running") for t in timers.values())

                state_changed = (
                    audio.get("master_volume") != self.last_audio.get("master_volume")
                    or audio.get("master_muted") != self.last_audio.get("master_muted")
                    or audio.get("mic_muted") != self.last_audio.get("mic_muted")
                    or audio.get("output_device_id") != self.last_audio.get("output_device_id")
                    or sessions != self.last_sessions
                    or np_info != self.last_now_playing
                    or metrics != self.last_metrics
                    or has_active_timer
                )
                self.last_audio = audio
                self.last_sessions = sessions
                self.last_now_playing = np_info
                self.last_metrics = metrics
                self.last_foreground = fg

                if state_changed and self.clients:
                    await self.broadcast(
                        {
                            "type": "state_update",
                            "audio": audio,
                            "app_sessions": sessions,
                            "now_playing": np_info,
                            "metrics": metrics,
                            "timers": timers,
                            "toggles": executor.get_toggle_states(),
                            "obs": obs_client.get_state(),
                            "foreground": fg,
                        }
                    )

                # Automatic profile switching based on foreground Windows app
                cfg = store.get_config()
                if os.environ.get("TACTIL_SAFE_MODE") != "1" and cfg.get("settings", {}).get("auto_switch_enabled", True):
                    proc = (fg.get("process") or "").lower()
                    title = (fg.get("title") or "").lower()
                    if proc and proc != self.last_matched_process:
                        matched_profile_id = None
                        for prof in cfg.get("profiles", []):
                            rules = prof.get("auto_switch_apps") or []
                            for rule in rules:
                                r = str(rule).strip().lower()
                                if not r:
                                    continue
                                if r == proc or r in proc or r in title:
                                    matched_profile_id = prof["id"]
                                    break
                            if matched_profile_id:
                                break
                        self.last_matched_process = proc
                        if matched_profile_id and matched_profile_id != self.auto_switched_profile:
                            self.auto_switched_profile = matched_profile_id
                            if self.clients:
                                await self.broadcast(
                                    {
                                        "type": "auto_switch_profile",
                                        "profile_id": matched_profile_id,
                                        "process": fg.get("process", ""),
                                    }
                                )
            except Exception:
                pass
            await asyncio.sleep(0.6)


hub = ConnectionHub()
plugin_supervisor = PluginSupervisor(DATA_DIR / "plugins")

executor.set_context_providers(
    state_provider=lambda: {
        "obs": obs_client.get_state(),
        "audio": hub.last_audio,
        "window": hub.last_foreground,
        "toggles": executor.get_toggle_states(),
        "metrics": hub.last_metrics,
    },
    global_vars_provider=lambda: store.get_config().get("variables") or {},
    plugin_invoker=plugin_supervisor.invoke_plugin,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    obs_client.set_callback(hub.broadcast_obs)
    obs_cfg = store.get_config().get("settings", {}).get("obs") or {}
    await obs_client.configure(obs_cfg)
    task = asyncio.create_task(hub.poll_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        await obs_client.stop()
        await plugin_supervisor.stop_all()


app = FastAPI(title="Tactil Local Agent", lifespan=lifespan)


@app.middleware("http")
async def lan_only_middleware(request: Request, call_next):
    client_host = request.client.host if request.client else None
    if not is_local_or_lan_ip(client_host):
        return JSONResponse(
            status_code=403,
            content={"detail": "Access denied: Tactil is restricted to local LAN only."},
        )

    # Prevent DNS rebinding via Host header allowlist
    if not is_allowed_host(request.headers.get("host")):
        return JSONResponse(
            status_code=403,
            content={"detail": "Forbidden Host header."},
        )

    # Reject cross-origin requests from arbitrary websites
    if not is_allowed_origin(request.headers.get("origin")):
        return JSONResponse(
            status_code=403,
            content={"detail": "Cross-origin requests are not allowed."},
        )

    # Require custom CSRF header on all state-changing HTTP methods
    if request.method in ("POST", "PUT", "DELETE", "PATCH"):
        if request.headers.get("x-tactil-request") != "1":
            return JSONResponse(
                status_code=403,
                content={"detail": "Missing required CSRF header."},
            )

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if request.url.path in ("/", "/editor") or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-cache"
    if not request.url.path.startswith("/uploads/"):
        response.headers.setdefault("Content-Security-Policy", CSP_HEADER)
    return response


def _get_request_token(request: Request) -> Optional[str]:
    return (
        request.cookies.get("tactil_token")
        or request.cookies.get("tactil_token")
        or request.cookies.get("tactil_token")
        or request.headers.get("X-Deck-Token")
    )


def _require_auth(request: Request, localhost_only: bool = False) -> None:
    client_host = request.client.host if request.client else None
    if is_loopback_ip(client_host):
        return
    if localhost_only:
        raise HTTPException(status_code=403, detail="This action is restricted to localhost.")
    token = _get_request_token(request)
    if not store.is_valid_token(token):
        raise HTTPException(status_code=401, detail="Pairing required")


# ---------- Static & PWA Routes ----------

app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/uploads/{filename}")
async def serve_upload(filename: str, request: Request):
    _require_auth(request)
    safe = Path(filename).name
    ext = Path(safe).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(status_code=404, detail="Not found")
    target = (UPLOADS_DIR / safe).resolve()
    try:
        target.relative_to(UPLOADS_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=404, detail="Not found")
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Not found")

    headers = {
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
    }
    if ext == ".svg":
        headers["Content-Disposition"] = f'attachment; filename="{safe}"'
    return FileResponse(target, headers=headers)


@app.get("/")
async def serve_deck():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/editor")
async def serve_editor():
    return FileResponse(FRONTEND_DIR / "editor.html")


@app.get("/manifest.json")
async def serve_manifest():
    return FileResponse(FRONTEND_DIR / "manifest.json", media_type="application/manifest+json")


@app.get("/sw.js")
async def serve_sw():
    return FileResponse(FRONTEND_DIR / "sw.js", media_type="application/javascript")


# ---------- Auth & Pairing ----------


@app.get("/api/info")
async def api_info(request: Request):
    client_host = request.client.host if request.client else None
    local = is_loopback_ip(client_host)
    token = _get_request_token(request)
    authed = local or store.is_valid_token(token)

    if not authed:
        return {"authenticated": False, "is_localhost": False}

    lan_ips = get_lan_ips()
    primary_ip = lan_ips[0]
    port = request.url.port or SERVER_PORT
    pin = store.get_pin()
    pair_url = f"http://{primary_ip}:{port}/?pin={pin}"

    payload: Dict[str, Any] = {
        "authenticated": True,
        "is_localhost": local,
        "version": updater.APP_VERSION,
        "safe_mode": os.environ.get("TACTIL_SAFE_MODE") == "1",
        "latency": executor.get_latency_stats(),
        "port": port,
        "lan_urls": [f"http://{ip}:{port}" for ip in lan_ips],
        "editor_url": f"http://localhost:{port}/editor",
        "connected_clients": len(hub.clients),
    }
    if local:
        payload["pin"] = pin
        payload["pair_url"] = pair_url
        payload["qr_data_url"] = make_qr_data_url(pair_url)
    return payload


@app.post("/api/pair")
async def api_pair(request: Request):
    client_ip = (request.client.host if request.client else "unknown") or "unknown"
    retry_after = _check_pair_rate_limit(client_ip)
    if retry_after is not None:
        return JSONResponse(
            status_code=429,
            content={"detail": f"Too many failed PIN attempts. Try again in {retry_after}s."},
            headers={"Retry-After": str(retry_after)},
        )

    body = await _read_json_body(request, max_bytes=1024)
    pin = str(body.get("pin", "")).strip()
    token = store.pair_with_pin(pin)
    if not token:
        _record_pair_failure(client_ip)
        raise HTTPException(status_code=401, detail="Invalid pairing PIN")

    _clear_pair_failures(client_ip)
    resp = JSONResponse({"ok": True})
    resp.set_cookie(
        "tactil_token",
        token,
        max_age=60 * 60 * 24 * 365,
        httponly=True,
        samesite="strict",
    )
    return resp


@app.post("/api/pin/regenerate")
async def api_regenerate_pin(request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=1024, allow_empty=True)
    revoke = bool(body.get("revoke_tokens", False))
    new_pin = store.regenerate_pin(revoke_tokens=revoke)
    if revoke:
        await hub.disconnect_remote_clients(code=4401, reason="Device revoked")
    lan_ip = get_lan_ips()[0]
    port = request.url.port or SERVER_PORT
    pair_url = f"http://{lan_ip}:{port}/?pin={new_pin}"
    return {
        "ok": True,
        "pin": new_pin,
        "pair_url": pair_url,
        "qr_data_url": make_qr_data_url(pair_url),
    }


# ---------- Config CRUD ----------


@app.get("/api/config")
async def api_get_config(request: Request):
    _require_auth(request)
    return store.get_public_config()


@app.put("/api/config")
async def api_put_config(request: Request):
    _require_auth(request, localhost_only=True)
    raw = await request.body()
    if len(raw) > MAX_CONFIG_BYTES:
        raise HTTPException(status_code=413, detail="Config payload too large (max 2 MB)")
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")
    try:
        saved = store.save_config(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await obs_client.configure(saved.get("settings", {}).get("obs") or {})
    public_cfg = store.get_public_config()
    await hub.broadcast({"type": "config_updated", "config": public_cfg})
    return {"ok": True, "config": public_cfg}


@app.post("/api/config/reset")
async def api_reset_config(request: Request):
    _require_auth(request, localhost_only=True)
    store.reset_config()
    public_cfg = store.get_public_config()
    await hub.broadcast({"type": "config_updated", "config": public_cfg})
    return {"ok": True, "config": public_cfg}


# ---------- GitHub Updates (Localhost Only) ----------


@app.get("/api/updates/check")
async def api_check_updates(request: Request):
    _require_auth(request, localhost_only=True)
    return await updater.check_for_updates()


@app.post("/api/updates/apply")
async def api_apply_update(request: Request):
    _require_auth(request, localhost_only=True)
    return await updater.apply_update()


# ---------- Windows DPAPI Secrets Vault (Localhost Only) ----------


@app.get("/api/vault/keys")
async def api_vault_list(request: Request):
    _require_auth(request, localhost_only=True)
    return {"keys": vault.list_keys()}


@app.post("/api/vault/set")
async def api_vault_set(request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=8192)
    name = str(body.get("name", "")).strip()
    value = str(body.get("value", ""))
    if not name or not value:
        raise HTTPException(status_code=400, detail="Secret name and value are required")
    try:
        vault.set_secret(name, value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "keys": vault.list_keys()}


@app.delete("/api/vault/{name}")
async def api_vault_delete(name: str, request: Request):
    _require_auth(request, localhost_only=True)
    vault.delete_secret(name.strip())
    return {"ok": True, "keys": vault.list_keys()}


# ---------- Custom Icon Uploads ----------


@app.post("/api/icons/upload")
async def api_upload_icon(request: Request, file: UploadFile = File(...)):
    _require_auth(request, localhost_only=True)
    orig_name = file.filename or "icon.png"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported image format: {ext}")
    data = await _read_upload_limited(file, MAX_UPLOAD_BYTES)
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")

    if ext == ".svg":
        text = data.decode("utf-8", errors="ignore")
        if "<svg" not in text.lower() or _SVG_DANGEROUS_RE.search(text):
            raise HTTPException(status_code=400, detail="Invalid or unsafe SVG content")
    else:
        try:
            from PIL import Image

            with Image.open(io.BytesIO(data)) as im:
                im.verify()
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid or corrupted image file")

    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(orig_name).stem)[:32] or "icon"
    filename = f"{safe_stem}_{uuid.uuid4().hex[:6]}{ext}"
    dest = UPLOADS_DIR / filename
    dest.write_bytes(data)
    return {"ok": True, "filename": filename, "url": f"/uploads/{filename}"}


@app.get("/api/icons/uploads")
async def api_list_uploads(request: Request):
    _require_auth(request, localhost_only=True)
    items = []
    for p in sorted(UPLOADS_DIR.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
        if p.is_file() and p.suffix.lower() in ALLOWED_UPLOAD_EXTS:
            items.append({"filename": p.name, "url": f"/uploads/{p.name}"})
    return {"icons": items}


@app.delete("/api/icons/uploads/{filename}")
async def api_delete_upload(filename: str, request: Request):
    _require_auth(request, localhost_only=True)
    safe = Path(filename).name
    target = (UPLOADS_DIR / safe).resolve()
    try:
        target.relative_to(UPLOADS_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid filename")
    if target.exists() and target.is_file():
        target.unlink()
    return {"ok": True}


def _discover_windows_apps() -> List[Dict[str, str]]:
    """Return deduplicated running Windows apps and Start Menu shortcuts for icon extraction."""
    seen: set[str] = set()
    apps: List[Dict[str, str]] = []

    # 1. Running visible Windows applications
    for w in win_window.list_open_windows():
        p = (w.get("path") or "").strip()
        if not p or not os.path.isfile(p):
            continue
        key = p.lower()
        if key in seen:
            continue
        seen.add(key)
        name = Path(p).stem
        apps.append({"name": name, "process": w.get("process") or Path(p).name, "path": p, "source": "running"})

    # 2. Start Menu shortcuts (.lnk)
    start_dirs = [
        Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs",
        Path(os.environ.get("PROGRAMDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs",
    ]
    for root in start_dirs:
        if not root.exists():
            continue
        try:
            for lnk in root.rglob("*.lnk"):
                stem = lnk.stem
                if any(skip in stem.lower() for skip in ("uninstall", "readme", "help", "manual", "website")):
                    continue
                key = stem.lower()
                if key in seen:
                    continue
                seen.add(key)
                apps.append({"name": stem, "process": lnk.name, "path": str(lnk), "source": "installed"})
                if len(apps) >= 160:
                    break
        except Exception:
            pass

    apps.sort(key=lambda a: (0 if a["source"] == "running" else 1, a["name"].lower()))
    return apps


def _extract_windows_icon_to_png(target_path: str) -> Dict[str, Any]:
    """Extract the associated Windows icon from an .exe, .lnk, or .ico file into data/uploads/."""
    import hashlib
    import subprocess

    expanded = os.path.expandvars(target_path.strip().strip('"'))
    if not expanded or expanded.startswith(("\\\\", "//")):
        raise HTTPException(status_code=400, detail="Only local Windows file paths are allowed")
    src = Path(expanded)
    if src.suffix.lower() not in {".exe", ".lnk", ".ico"}:
        raise HTTPException(status_code=400, detail="Only .exe, .lnk, and .ico files are supported")
    if not src.exists() or not src.is_file():
        raise HTTPException(status_code=404, detail="File not found on Windows")
    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", src.stem)[:28] or "app"
    digest = hashlib.sha1(str(src).lower().encode("utf-8")).hexdigest()[:8]
    filename = f"app_{safe_stem}_{digest}.png"
    dest = UPLOADS_DIR / filename

    if dest.exists() and dest.stat().st_size > 0:
        return {"ok": True, "filename": filename, "url": f"/uploads/{filename}", "cached": True}

    # If it's already an .ico file, Pillow can decode the largest frame directly
    if src.suffix.lower() == ".ico":
        try:
            from PIL import Image

            with Image.open(src) as im:
                im.convert("RGBA").save(dest, format="PNG")
            return {"ok": True, "filename": filename, "url": f"/uploads/{filename}"}
        except Exception:
            pass

    ps_script = r"""
Add-Type -AssemblyName System.Drawing
$target = $env:TACTIL_ICON_SRC
$outPath = $env:TACTIL_ICON_OUT
if ($target.ToLower().EndsWith('.lnk')) {
  $ws = New-Object -ComObject WScript.Shell
  $sc = $ws.CreateShortcut($target)
  if ($sc.IconLocation -and $sc.IconLocation -notmatch '^,\s*0?$') {
    $iconPath = ($sc.IconLocation -split ',')[0].Trim('"')
    if (Test-Path $iconPath) { $target = $iconPath }
  } elseif ($sc.TargetPath -and (Test-Path $sc.TargetPath)) {
    $target = $sc.TargetPath
  }
}
$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($target)
if ($null -eq $icon) { throw "No icon found" }
$bmp = $icon.ToBitmap()
$bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$icon.Dispose()
"""
    env = os.environ.copy()
    env["TACTIL_ICON_SRC"] = str(src)
    env["TACTIL_ICON_OUT"] = str(dest)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    res = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
        env=env,
        capture_output=True,
        text=True,
        timeout=10,
        creationflags=flags,
    )
    if res.returncode != 0 or not dest.exists() or dest.stat().st_size == 0:
        logger.warning("Icon extraction failed for %s: %s", src.name, (res.stderr or res.stdout or "").strip())
        raise HTTPException(status_code=400, detail="Could not extract an icon from that file")

    return {"ok": True, "filename": filename, "url": f"/uploads/{filename}"}


@app.get("/api/icons/apps")
async def api_list_icon_apps(request: Request):
    _require_auth(request, localhost_only=True)
    apps = await asyncio.to_thread(_discover_windows_apps)
    return {"apps": apps}


@app.post("/api/icons/extract-app")
async def api_extract_app_icon(request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=4096)
    path = str(body.get("path", "")).strip()
    if not path:
        raise HTTPException(status_code=400, detail="Missing executable or shortcut path")
    return await asyncio.to_thread(_extract_windows_icon_to_png, path)


# ---------- System Inspection & Live Testing ----------


@app.get("/api/system/state")
async def api_system_state(request: Request):
    _require_auth(request)
    audio = await asyncio.to_thread(win_audio.get_audio_state)
    fg = await asyncio.to_thread(win_window.get_foreground_app)
    return {
        "audio": audio,
        "foreground": fg,
        "toggles": executor.get_toggle_states(),
        "connected_clients": len(hub.clients),
    }


@app.get("/api/system/audio-devices")
async def api_audio_devices(request: Request):
    _require_auth(request)
    devices = await asyncio.to_thread(win_audio.list_output_devices)
    return {"devices": devices}


@app.get("/api/system/audio-sessions")
async def api_audio_sessions(request: Request):
    _require_auth(request)
    sessions = await asyncio.to_thread(win_audio.list_audio_sessions)
    return {"sessions": sessions}


@app.get("/api/system/metrics")
async def api_system_metrics(request: Request):
    _require_auth(request)
    metrics = await asyncio.to_thread(sys_monitor.snapshot)
    return {"metrics": metrics}


@app.get("/api/system/now-playing")
async def api_now_playing(request: Request):
    _require_auth(request)
    info = await now_playing.get_now_playing()
    return {"now_playing": info}


@app.get("/api/obs/state")
async def api_obs_state(request: Request):
    _require_auth(request)
    return {"obs": obs_client.get_state()}


# ---------- Built-in Soundboard Audio Clips ----------


@app.post("/api/soundboard/upload")
async def api_upload_sound(request: Request, file: UploadFile = File(...)):
    _require_auth(request, localhost_only=True)
    orig_name = file.filename or "clip.wav"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_AUDIO_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported audio format: {ext} (use .mp3, .wav, .ogg, .flac)")
    data = await _read_upload_limited(file, MAX_AUDIO_BYTES)
    if not data:
        raise HTTPException(status_code=400, detail="Empty audio file")
    try:
        import soundfile as sf

        sf.info(io.BytesIO(data))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or corrupted audio file")
    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(orig_name).stem)[:40] or "clip"
    filename = f"{safe_stem}_{uuid.uuid4().hex[:5]}{ext}"
    SOUNDS_DIR.mkdir(parents=True, exist_ok=True)
    (SOUNDS_DIR / filename).write_bytes(data)
    return {"ok": True, "filename": filename}


@app.get("/api/soundboard/clips")
async def api_list_sounds(request: Request):
    _require_auth(request, localhost_only=True)
    return {"clips": soundboard.list_clips(), "devices": soundboard.list_output_devices()}


@app.delete("/api/soundboard/clips/{filename}")
async def api_delete_sound(filename: str, request: Request):
    _require_auth(request, localhost_only=True)
    safe = Path(filename).name
    target = (SOUNDS_DIR / safe).resolve()
    try:
        target.relative_to(SOUNDS_DIR.resolve())
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid filename")
    if target.exists() and target.is_file():
        target.unlink()
    return {"ok": True}


@app.get("/api/system/windows")
async def api_windows(request: Request):
    _require_auth(request, localhost_only=True)
    windows = await asyncio.to_thread(win_window.list_open_windows)
    # Deduplicate by process name for easy auto-switch selection
    processes = sorted({w["process"] for w in windows if w.get("process")}, key=str.lower)
    return {"windows": windows, "processes": processes}


@app.post("/api/actions/test")
async def api_test_action(request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=MAX_JSON_BODY_BYTES)
    if "button" in body:
        res = await executor.execute_button(body["button"])
    else:
        res = await executor.execute_action(body.get("action") or body)
    # Broadcast updated state immediately
    audio = await asyncio.to_thread(win_audio.get_audio_state)
    await hub.broadcast(
        {
            "type": "state_update",
            "audio": audio,
            "toggles": executor.get_toggle_states(),
            "foreground": hub.last_foreground,
        }
    )
    return res


# ---------- Snapshots, Diff & Rollback (Git-Friendly Workspace) ----------


@app.get("/api/snapshots")
async def api_list_snapshots(request: Request):
    _require_auth(request, localhost_only=True)
    return {"snapshots": store.list_snapshots()}


@app.post("/api/snapshots")
async def api_create_snapshot(request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=4096, allow_empty=True)
    label = str(body.get("label") or "Manual Snapshot").strip()[:80]
    snap = store.create_snapshot(label=label)
    return {"ok": True, "snapshot": snap, "snapshots": store.list_snapshots()}


@app.get("/api/snapshots/{snap_id}/diff")
async def api_diff_snapshot(snap_id: str, request: Request):
    _require_auth(request, localhost_only=True)
    res = store.diff_snapshot(snap_id)
    if not res:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    return res


@app.post("/api/snapshots/{snap_id}/rollback")
async def api_rollback_snapshot(snap_id: str, request: Request):
    _require_auth(request, localhost_only=True)
    restored = store.rollback_snapshot(snap_id)
    if not restored:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    public_cfg = store.get_public_config()
    await hub.broadcast({"type": "config_updated", "config": public_cfg})
    return {"ok": True, "config": public_cfg, "snapshots": store.list_snapshots()}


# ---------- DAG Workflow Runner & Dry-Run Debugger ----------


@app.post("/api/workflows/run")
async def api_run_workflow(request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=256 * 1024)
    workflow = body.get("workflow")
    if not isinstance(workflow, dict):
        raise HTTPException(status_code=400, detail="Missing 'workflow' object")
    dry_run = bool(body.get("dry_run", True))
    if bool(body.get("validate_only", False)):
        from backend.workflow_engine import validate_workflow
        ok, errs = validate_workflow(workflow)
        return {"ok": ok, "validation_errors": errs}
    return await executor.execute_workflow(workflow, dry_run=dry_run)


# ---------- Redacted Diagnostics & Safe Mode Bundle ----------


@app.get("/api/diagnostics/bundle")
async def api_diagnostics_bundle(request: Request):
    _require_auth(request, localhost_only=True)
    import platform
    import sys as _sys

    cfg = store.get_public_config()
    profiles = cfg.get("profiles") or []
    tile_count = sum(len(pg.get("buttons") or {}) for p in profiles for pg in (p.get("pages") or []))
    return {
        "schema_version": 2,
        "app_version": updater.APP_VERSION,
        "safe_mode": os.environ.get("TACTIL_SAFE_MODE") == "1",
        "os": platform.system(),
        "os_release": platform.release(),
        "python_version": _sys.version.split()[0],
        "connected_clients": len(hub.clients),
        "visible_clients": sum(1 for ws in hub.clients if hub.client_visible.get(ws, True)),
        "latency": executor.get_latency_stats(),
        "counts": {
            "profiles": len(profiles),
            "tiles": tile_count,
            "templates": len(cfg.get("templates") or []),
            "global_layers": len(cfg.get("global_layers") or []),
            "vault_keys": len(vault.list_keys()),
            "snapshots": len(store.list_snapshots()),
            "plugins": len(plugin_supervisor.list_plugins()),
        },
        "client_capabilities": list(hub.client_caps.values()),
        "obs_connected": bool(obs_client.get_state().get("connected")),
        "redacted_fields": ["vault.dpapi", "auth.json", "lan_ips", "obs.password", "user_paths"],
    }


# ---------- Sandboxed Plugin Runtime API ----------


@app.get("/api/plugins")
async def api_list_plugins(request: Request):
    _require_auth(request, localhost_only=True)
    return {"plugins": plugin_supervisor.list_plugins()}


@app.post("/api/plugins/rescan")
async def api_rescan_plugins(request: Request):
    _require_auth(request, localhost_only=True)
    return {"ok": True, "plugins": plugin_supervisor.rescan()}


@app.post("/api/plugins/{plugin_id}/start")
async def api_start_plugin(plugin_id: str, request: Request):
    _require_auth(request, localhost_only=True)
    res = await plugin_supervisor.start_plugin(plugin_id)
    return {**res, "plugins": plugin_supervisor.list_plugins()}


@app.post("/api/plugins/{plugin_id}/stop")
async def api_stop_plugin(plugin_id: str, request: Request):
    _require_auth(request, localhost_only=True)
    res = await plugin_supervisor.stop_plugin(plugin_id)
    return {**res, "plugins": plugin_supervisor.list_plugins()}


@app.post("/api/plugins/{plugin_id}/invoke")
async def api_invoke_plugin(plugin_id: str, request: Request):
    _require_auth(request, localhost_only=True)
    body = await _read_json_body(request, max_bytes=32 * 1024, allow_empty=True)
    cmd = str(body.get("command") or "greet").strip()
    params = body.get("params") if isinstance(body.get("params"), dict) else {}
    res = await plugin_supervisor.invoke_plugin(plugin_id, cmd, params)
    return {**res, "plugins": plugin_supervisor.list_plugins()}


# ---------- Real-Time WebSocket Hub ----------


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    client_host = ws.client.host if ws.client else None
    if not is_local_or_lan_ip(client_host):
        await ws.close(code=4403, reason="LAN only")
        return

    if not is_allowed_host(ws.headers.get("host")) or not is_allowed_origin(ws.headers.get("origin")):
        await ws.close(code=4403, reason="Forbidden origin")
        return

    is_local = is_loopback_ip(client_host)
    token = (
        ws.cookies.get("tactil_token")
        or ws.cookies.get("tactil_token")
        or ws.cookies.get("tactil_token")
    )
    if not is_local and not store.is_valid_token(token):
        await ws.close(code=4401, reason="Unauthorized")
        return

    if not is_local:
        remote_count = sum(1 for c in hub.clients if not hub.client_is_loopback.get(c, False))
        if remote_count >= MAX_REMOTE_WS_CLIENTS:
            await ws.close(code=4429, reason="Too many connected devices")
            return

    await hub.connect(ws, is_loopback=is_local)
    msg_timestamps: List[float] = []
    try:
        # Send immediate initial hydration snapshot (with secrets redacted)
        audio = await asyncio.to_thread(win_audio.get_audio_state)
        sessions = await asyncio.to_thread(win_audio.list_audio_sessions)
        np_info = await now_playing.get_now_playing()
        metrics = await asyncio.to_thread(sys_monitor.snapshot)
        await ws.send_json(
            {
                "type": "init",
                "config": store.get_public_config(),
                "audio": audio,
                "app_sessions": sessions,
                "now_playing": np_info,
                "metrics": metrics,
                "timers": executor.get_timer_states(),
                "obs": obs_client.get_state(),
                "toggles": executor.get_toggle_states(),
                "foreground": hub.last_foreground,
            }
        )

        import json as _json

        while True:
            raw_text = await ws.receive_text()
            if len(raw_text.encode("utf-8")) > WS_MAX_MSG_BYTES:
                await ws.close(code=1009, reason="Message too large")
                break

            now_ts = time.monotonic()
            msg_timestamps = [t for t in msg_timestamps if now_ts - t < 1.0]
            if len(msg_timestamps) >= WS_MAX_MSGS_PER_SEC:
                continue
            msg_timestamps.append(now_ts)

            try:
                msg = _json.loads(raw_text)
            except Exception:
                continue
            if not isinstance(msg, dict):
                continue
            mtype = msg.get("type")

            if mtype == "ping":
                await ws.send_json({"type": "pong", "ts": msg.get("ts")})
                continue

            if mtype == "trigger":
                req_id = msg.get("req_id")
                profile_id = str(msg.get("profile_id", ""))[:64]
                button_id = str(msg.get("button_id", ""))[:64]
                reset_timer = bool(msg.get("reset_timer", False))
                step_delta = int(msg.get("step_delta", 0) or 0)
                button = store.find_button(profile_id, button_id)
                if not button:
                    await ws.send_json({"type": "trigger_result", "req_id": req_id, "button_id": button_id, "ok": False, "error": "Button not found"})
                    continue
                try:
                    result = await executor.execute_button(button, reset_timer=reset_timer, step_delta=step_delta)
                except Exception as exc:
                    logger.exception("Error executing button %s", button_id)
                    result = {"ok": False, "error": "Action execution failed"}

                await ws.send_json(
                    {
                        "type": "trigger_result",
                        "req_id": req_id,
                        "button_id": button_id,
                        "result": result,
                        "ok": bool(result.get("ok", True)),
                        "warning": result.get("warning", ""),
                    }
                )

                # Immediately sync state if audio, toggle, timer, or OBS changed
                atype = (button.get("action") or {}).get("type")
                if button.get("type") in ("toggle", "timer", "widget") or atype in ("volume", "mic", "audio_device", "app_volume", "obs", "multi_action"):
                    audio_now = await asyncio.to_thread(win_audio.get_audio_state)
                    sessions_now = await asyncio.to_thread(win_audio.list_audio_sessions)
                    hub.last_audio = audio_now
                    hub.last_sessions = sessions_now
                    await hub.broadcast(
                        {
                            "type": "state_update",
                            "audio": audio_now,
                            "app_sessions": sessions_now,
                            "now_playing": hub.last_now_playing,
                            "metrics": hub.last_metrics,
                            "timers": executor.get_timer_states(),
                            "obs": obs_client.get_state(),
                            "toggles": executor.get_toggle_states(),
                            "foreground": hub.last_foreground,
                        }
                    )
            elif mtype == "manual_profile_select":
                # Allow user to override auto-switched profile without bouncing back immediately
                hub.auto_switched_profile = str(msg.get("profile_id", ""))[:64]
            elif mtype == "visibility":
                hub.client_visible[ws] = bool(msg.get("visible", True))
            elif mtype == "hello":
                caps = msg.get("capabilities") if isinstance(msg.get("capabilities"), dict) else {}
                hub.client_caps[ws] = {
                    "protocol": int(msg.get("protocol", 2) or 2),
                    "device_id": str(msg.get("device_id") or "client")[:64],
                    "capabilities": caps,
                }
    except WebSocketDisconnect:
        hub.disconnect(ws)
    except Exception:
        hub.disconnect(ws)
