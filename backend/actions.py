"""
Action execution engine for iPadDeck.
Dispatches hotkeys, multi-action macros, app launches, media/volume/mic/audio device controls,
text snippets, PowerShell/CMD scripts, HTTP webhooks, and toggle state transitions.
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import time
from typing import Any, Dict

import httpx

from backend import win_audio, win_input, win_window
from backend.obs_client import obs_client
from backend.soundboard import soundboard


class ActionExecutor:
    """Executes Stream Deck actions with minimal latency and tracks custom toggle & timer states."""

    def __init__(self) -> None:
        self.toggle_states: Dict[str, bool] = {}
        # btn_id -> {"duration_sec": int, "remaining_sec": float, "running": bool, "started_at": float, "finished": bool}
        self.timers: Dict[str, Dict[str, Any]] = {}

    def get_toggle_states(self) -> Dict[str, bool]:
        return dict(self.toggle_states)

    def get_timer_states(self) -> Dict[str, Dict[str, Any]]:
        now = time.monotonic()
        snapshot: Dict[str, Dict[str, Any]] = {}
        for bid, t in list(self.timers.items()):
            rem = t["remaining_sec"]
            running = t["running"]
            finished = t["finished"]
            if running:
                elapsed = now - t["started_at"]
                rem = max(0.0, t["remaining_sec"] - elapsed)
                if rem <= 0.0:
                    running = False
                    finished = True
                    t["running"] = False
                    t["remaining_sec"] = 0.0
                    t["finished"] = True
            snapshot[bid] = {
                "duration_sec": t["duration_sec"],
                "remaining_sec": int(round(rem)),
                "running": running,
                "finished": finished,
            }
        return snapshot

    def handle_timer_tap(self, btn_id: str, duration_sec: int, reset: bool = False) -> Dict[str, Any]:
        dur = max(1, int(duration_sec or 300))
        now = time.monotonic()
        cur = self.timers.get(btn_id)

        if reset or not cur or cur.get("finished"):
            self.timers[btn_id] = {
                "duration_sec": dur,
                "remaining_sec": float(dur),
                "running": not reset,
                "started_at": now,
                "finished": False,
            }
        elif cur["running"]:
            elapsed = now - cur["started_at"]
            cur["remaining_sec"] = max(0.0, cur["remaining_sec"] - elapsed)
            cur["running"] = False
            cur["finished"] = cur["remaining_sec"] <= 0.0
        else:
            if cur["remaining_sec"] <= 0.0:
                cur["remaining_sec"] = float(dur)
            cur["running"] = True
            cur["started_at"] = now
            cur["finished"] = False

        return {"ok": True, "type": "timer", "timer": self.get_timer_states().get(btn_id)}

    async def execute_button(self, button: Dict[str, Any], reset_timer: bool = False) -> Dict[str, Any]:
        """Execute a button definition (handling toggle, live widget, timer, or normal action)."""
        btn_type = button.get("type", "action")
        btn_id = button.get("id", "")

        if btn_type == "timer":
            dur = int((button.get("action") or {}).get("duration_sec") or button.get("duration_sec") or 300)
            return self.handle_timer_tap(btn_id, dur, reset=reset_timer)

        if btn_type == "widget":
            # Tapping a Now Playing widget toggles Play/Pause; other widgets execute optional action
            widget_kind = button.get("widget_kind", "")
            if widget_kind == "now_playing":
                return await self.execute_action({"type": "media", "mode": "play_pause"})
            if button.get("action"):
                return await self.execute_action(button["action"])
            return {"ok": True, "noop": True}

        if btn_type == "toggle":
            binding = button.get("state_binding", "custom")
            if binding in ("mic_mute", "master_mute", "obs_record", "obs_stream", "obs_replay", "obs_scene", "obs_mute", "app_mute"):
                action = button.get("action") or (
                    {"type": "mic", "mode": "toggle_mute"}
                    if binding == "mic_mute"
                    else {"type": "volume", "mode": "toggle_mute"}
                )
                return await self.execute_action(action)

            # Custom two-state toggle
            current = self.toggle_states.get(btn_id, False)
            new_state = not current
            self.toggle_states[btn_id] = new_state
            chosen_action = button.get("action") if new_state else (button.get("off_action") or button.get("action"))
            result = await self.execute_action(chosen_action or {})
            result["toggle_id"] = btn_id
            result["toggle_state"] = new_state
            return result

        action = button.get("action") or {}
        return await self.execute_action(action)

    async def execute_action(self, action: Dict[str, Any], _depth: int = 0) -> Dict[str, Any]:
        """Execute a single action payload."""
        if _depth > 5:
            return {"ok": False, "error": "Macro nesting depth limit exceeded"}
        atype = (action.get("type") or "").strip().lower()
        if not atype or atype == "none":
            return {"ok": True, "noop": True}

        if atype == "hotkey":
            keys = action.get("keys") or []
            hold_ms = max(10, min(2000, int(action.get("hold_ms", 45))))
            await asyncio.to_thread(win_input.send_hotkey, keys, hold_ms)
            return {"ok": True, "type": "hotkey", "keys": keys}

        if atype == "multi_action":
            steps = (action.get("steps") or [])[:50]
            results = []
            for step in steps:
                delay_ms = max(0, min(60000, int(step.get("delay_ms", 0))))
                if delay_ms > 0:
                    await asyncio.sleep(delay_ms / 1000.0)
                sub_action = step.get("action") or {}
                res = await self.execute_action(sub_action, _depth=_depth + 1)
                results.append(res)
            return {"ok": True, "type": "multi_action", "steps_run": len(results)}

        if atype == "launch":
            return await asyncio.to_thread(
                win_window.launch_or_focus,
                str(action.get("target", "")),
                str(action.get("args", "")),
                str(action.get("working_dir", "")),
                bool(action.get("focus_if_running", True)),
                str(action.get("process_match", "")),
                str(action.get("title_match", "")),
            )

        if atype == "media":
            mode = str(action.get("mode", "play_pause")).lower()
            key_map = {
                "play_pause": "mediaplaypause",
                "next": "medianext",
                "prev": "mediaprev",
                "stop": "mediastop",
            }
            key = key_map.get(mode)
            if not key:
                return {"ok": False, "error": f"Unknown media mode: {mode}"}
            await asyncio.to_thread(win_input.send_media_key, key)
            return {"ok": True, "type": "media", "mode": mode}

        if atype == "volume":
            mode = str(action.get("mode", "toggle_mute")).lower()
            if mode == "up":
                step = abs(int(action.get("step", 6)))
                return await asyncio.to_thread(win_audio.adjust_master_volume, step)
            if mode == "down":
                step = abs(int(action.get("step", 6)))
                return await asyncio.to_thread(win_audio.adjust_master_volume, -step)
            if mode == "set":
                level = int(action.get("level", 50))
                return await asyncio.to_thread(win_audio.set_master_volume, level)
            if mode in ("mute", "unmute", "toggle_mute"):
                m = "toggle" if mode == "toggle_mute" else mode
                return await asyncio.to_thread(win_audio.set_master_mute, m)
            return {"ok": False, "error": f"Unknown volume mode: {mode}"}

        if atype == "mic":
            mode = str(action.get("mode", "toggle_mute")).lower()
            m = "toggle" if mode == "toggle_mute" else mode
            return await asyncio.to_thread(win_audio.set_mic_mute, m)

        if atype == "audio_device":
            mode = str(action.get("mode", "cycle")).lower()
            if mode == "set":
                device = str(action.get("device", ""))
                return await asyncio.to_thread(win_audio.set_default_output_device, device)
            devices = action.get("devices") or []
            return await asyncio.to_thread(win_audio.cycle_output_device, devices)

        if atype == "system":
            mode = str(action.get("mode", "lock_pc")).lower()
            if mode == "lock_pc":
                return await asyncio.to_thread(win_window.lock_workstation)
            return {"ok": False, "error": f"Unknown system mode: {mode}"}

        if atype == "text":
            text = str(action.get("text", ""))
            mode = str(action.get("mode", "paste")).lower()
            press_enter = bool(action.get("press_enter", False))
            restore_cb = bool(action.get("restore_clipboard", True))
            if mode == "type":
                await asyncio.to_thread(win_input.type_unicode_text, text)
            else:
                await asyncio.to_thread(win_input.paste_text, text, restore_cb)
            if press_enter:
                await asyncio.sleep(0.03)
                await asyncio.to_thread(win_input.send_hotkey, ["enter"], 25)
            return {"ok": True, "type": "text", "mode": mode}

        if atype == "shell":
            shell_kind = str(action.get("shell", "powershell")).lower()
            command = str(action.get("command", "")).strip()
            hidden = bool(action.get("hidden", True))
            if not command:
                return {"ok": False, "error": "Empty shell command"}
            return await asyncio.to_thread(self._run_shell, shell_kind, command, hidden)

        if atype == "webhook":
            url = str(action.get("url", "")).strip()
            method = str(action.get("method", "POST")).upper()
            headers = action.get("headers") or {}
            body = action.get("body", "")
            timeout_s = float(action.get("timeout_s", 5.0))
            if not url:
                return {"ok": False, "error": "Webhook URL is required"}
            return await self._fire_webhook(url, method, headers, body, timeout_s)

        if atype == "profile":
            return {"ok": True, "type": "profile", "profile_id": action.get("profile_id", "")}

        if atype == "app_volume":
            app_name = str(action.get("app", "__active__")).strip() or "__active__"
            mode = str(action.get("mode", "toggle_mute")).lower()
            if mode == "up":
                step = abs(int(action.get("step", 10)))
                return await asyncio.to_thread(win_audio.adjust_app_volume, app_name, step)
            if mode == "down":
                step = abs(int(action.get("step", 10)))
                return await asyncio.to_thread(win_audio.adjust_app_volume, app_name, -step)
            if mode == "set":
                level = int(action.get("level", 50))
                return await asyncio.to_thread(win_audio.set_app_volume, app_name, level)
            if mode in ("mute", "unmute", "toggle_mute"):
                m = "toggle" if mode == "toggle_mute" else mode
                return await asyncio.to_thread(win_audio.set_app_mute, app_name, m)
            return {"ok": False, "error": f"Unknown app_volume mode: {mode}"}

        if atype == "soundboard":
            mode = str(action.get("mode", "play")).lower()
            if mode == "stop_all":
                return await asyncio.to_thread(soundboard.stop_all)
            filename = str(action.get("filename", "")).strip()
            if not filename:
                return {"ok": False, "error": "No audio clip selected"}
            return await asyncio.to_thread(
                soundboard.play_clip,
                filename,
                float(action.get("volume", 1.0)),
                str(action.get("device", "")),
                bool(action.get("also_monitor", False)),
                bool(action.get("stop_previous", False)),
            )

        if atype == "obs":
            return await obs_client.execute(action)

        if atype == "window":
            mode = str(action.get("mode", "snap_left")).lower()
            return await asyncio.to_thread(win_window.window_manage, mode)

        if atype == "display":
            mode = str(action.get("mode", "monitors_off")).lower()
            return await asyncio.to_thread(win_window.display_power_action, mode)

        return {"ok": False, "error": f"Unsupported action type: {atype}"}

    @staticmethod
    def _run_shell(shell_kind: str, command: str, hidden: bool) -> Dict[str, Any]:
        creationflags = subprocess.CREATE_NO_WINDOW if hidden else subprocess.CREATE_NEW_CONSOLE
        if shell_kind == "cmd":
            cmd = ["cmd.exe", "/c", command]
        else:
            cmd = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command]
        subprocess.Popen(cmd, creationflags=creationflags)
        return {"ok": True, "type": "shell", "shell": shell_kind}

    @staticmethod
    async def _fire_webhook(
        url: str,
        method: str,
        headers: Dict[str, str],
        body: Any,
        timeout_s: float,
    ) -> Dict[str, Any]:
        from urllib.parse import urlparse
        import ipaddress as _ipaddress

        parsed = urlparse(url)
        if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
            return {"ok": False, "error": "Webhook URL must use http:// or https://"}

        hostname = (parsed.hostname or "").lower()
        if hostname in ("metadata.google.internal", "metadata"):
            return {"ok": False, "error": "Blocked metadata hostname"}
        try:
            ip = _ipaddress.ip_address(hostname)
            if ip.is_link_local or ip.is_unspecified:
                return {"ok": False, "error": "Blocked link-local or unspecified IP address"}
        except ValueError:
            pass

        allowed_methods = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"}
        safe_method = method.upper() if method.upper() in allowed_methods else "POST"
        safe_timeout = max(0.5, min(15.0, float(timeout_s or 5.0)))

        req_headers = {str(k): str(v) for k, v in headers.items()} if isinstance(headers, dict) else {}
        content = None
        json_payload = None
        if isinstance(body, (dict, list)):
            json_payload = body
        elif isinstance(body, str) and body.strip():
            try:
                json_payload = json.loads(body)
            except Exception:
                content = body.encode("utf-8")

        import ssl

        tls_ctx = ssl.create_default_context()
        tls_ctx.minimum_version = ssl.TLSVersion.TLSv1_2

        async with httpx.AsyncClient(timeout=safe_timeout, follow_redirects=False, verify=tls_ctx) as client:
            resp = await client.request(
                method=safe_method,
                url=url,
                headers=req_headers,
                json=json_payload,
                content=content,
            )
            return {"ok": 200 <= resp.status_code < 400, "status": resp.status_code}
