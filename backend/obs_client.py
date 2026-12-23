"""
Lightweight async OBS Studio WebSocket v5 client (uses `websockets`, zero extra deps).
Maintains live state (connected, current_scene, scenes, recording, streaming, replay_active,
input_mutes) and pushes real-time events to Tactil.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import uuid
from typing import Any, Awaitable, Callable, Dict, List, Optional

import websockets

logger = logging.getLogger("tactil.obs")


class OBSClient:
    """Async OBS WebSocket v5 manager with auto-reconnect and live event sync."""

    def __init__(self) -> None:
        self._host = "127.0.0.1"
        self._port = 4455
        self._password = ""
        self._enabled = False
        self._ws: Any = None
        self._task: Optional[asyncio.Task] = None
        self._pending: Dict[str, asyncio.Future] = {}
        self._on_state_change: Optional[Callable[[Dict[str, Any]], Awaitable[None]]] = None

        self.state: Dict[str, Any] = {
            "enabled": False,
            "connected": False,
            "current_scene": "",
            "scenes": [],
            "recording": False,
            "streaming": False,
            "replay_active": False,
            "inputs": [],
            "input_mutes": {},
            "last_error": "",
        }

    def set_callback(self, cb: Callable[[Dict[str, Any]], Awaitable[None]]) -> None:
        self._on_state_change = cb

    def get_state(self) -> Dict[str, Any]:
        return dict(self.state)

    async def configure(self, obs_cfg: Dict[str, Any]) -> None:
        import re as _re

        raw_host = str(obs_cfg.get("host") or "127.0.0.1").strip()
        if not _re.fullmatch(r"[a-zA-Z0-9.\-:\[\]]{1,253}", raw_host):
            raw_host = "127.0.0.1"
        host = raw_host
        try:
            port = max(1, min(65535, int(obs_cfg.get("port") or 4455)))
        except (TypeError, ValueError):
            port = 4455
        from backend.vault import vault

        password = vault.resolve_string(str(obs_cfg.get("password") or ""))
        enabled = bool(obs_cfg.get("enabled", False))

        changed = (
            host != self._host
            or port != self._port
            or password != self._password
            or enabled != self._enabled
        )
        self._host = host
        self._port = port
        self._password = password
        self._enabled = enabled
        self.state["enabled"] = enabled

        if not changed and (not enabled or (self._task and not self._task.done())):
            return

        await self.stop()
        if enabled:
            self._task = asyncio.create_task(self._run_loop())
        else:
            self.state["connected"] = False
            self.state["last_error"] = ""
            await self._emit_state()

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        if self._ws:
            try:
                await self._ws.close()
            except Exception:
                pass
            self._ws = None
        for fut in list(self._pending.values()):
            if not fut.done():
                fut.cancel()
        self._pending.clear()
        self.state["connected"] = False

    async def _emit_state(self) -> None:
        if self._on_state_change:
            try:
                await self._on_state_change(self.get_state())
            except Exception:
                pass

    @staticmethod
    def _build_auth(password: str, salt: str, challenge: str) -> str:
        secret = base64.b64encode(hashlib.sha256((password + salt).encode("utf-8")).digest()).decode("ascii")
        return base64.b64encode(hashlib.sha256((secret + challenge).encode("utf-8")).digest()).decode("ascii")

    async def _run_loop(self) -> None:
        while self._enabled:
            url = f"ws://{self._host}:{self._port}"
            try:
                async with websockets.connect(url, open_timeout=3, ping_interval=20) as ws:
                    self._ws = ws
                    hello_raw = await asyncio.wait_for(ws.recv(), timeout=5)
                    hello = json.loads(hello_raw)
                    d = hello.get("d", {})
                    identify_d: Dict[str, Any] = {"rpcVersion": d.get("rpcVersion", 1), "eventSubscriptions": 0xFFFF}
                    auth_info = d.get("authentication")
                    if auth_info:
                        identify_d["authentication"] = self._build_auth(
                            self._password, auth_info["salt"], auth_info["challenge"]
                        )
                    await ws.send(json.dumps({"op": 1, "d": identify_d}))
                    identified_raw = await asyncio.wait_for(ws.recv(), timeout=5)
                    identified = json.loads(identified_raw)
                    if identified.get("op") != 2:
                        raise RuntimeError("OBS WebSocket authentication failed")

                    self.state["connected"] = True
                    self.state["last_error"] = ""
                    asyncio.create_task(self._hydrate_state())

                    async for raw in ws:
                        msg = json.loads(raw)
                        op = msg.get("op")
                        data = msg.get("d", {})
                        if op == 7:  # RequestResponse
                            req_id = data.get("requestId")
                            fut = self._pending.pop(req_id, None)
                            if fut and not fut.done():
                                fut.set_result(data)
                        elif op == 5:  # Event
                            await self._handle_event(data.get("eventType", ""), data.get("eventData") or {})
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("OBS WebSocket connection error: %s", exc)
                self.state["connected"] = False
                self.state["last_error"] = "Connection failed"
                self._ws = None
                await self._emit_state()
                await asyncio.sleep(4.0)

    async def request(self, request_type: str, request_data: Optional[Dict[str, Any]] = None, timeout: float = 4.0) -> Dict[str, Any]:
        if not self._ws or not self.state.get("connected"):
            return {"ok": False, "error": "OBS is not connected"}
        req_id = uuid.uuid4().hex
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        self._pending[req_id] = fut
        payload = {"op": 6, "d": {"requestType": request_type, "requestId": req_id}}
        if request_data:
            payload["d"]["requestData"] = request_data
        await self._ws.send(json.dumps(payload))
        try:
            resp = await asyncio.wait_for(fut, timeout=timeout)
        except asyncio.TimeoutError:
            self._pending.pop(req_id, None)
            return {"ok": False, "error": f"OBS request timed out: {request_type}"}
        status = resp.get("requestStatus", {})
        if not status.get("result", False):
            return {"ok": False, "error": status.get("comment") or f"OBS error {status.get('code')}"}
        return {"ok": True, "data": resp.get("responseData") or {}}

    async def _hydrate_state(self) -> None:
        try:
            sc = await self.request("GetSceneList")
            if sc.get("ok"):
                d = sc["data"]
                self.state["current_scene"] = d.get("currentProgramSceneName", "")
                self.state["scenes"] = [s.get("sceneName", "") for s in reversed(d.get("scenes") or []) if s.get("sceneName")]

            rec = await self.request("GetRecordStatus")
            if rec.get("ok"):
                self.state["recording"] = bool(rec["data"].get("outputActive", False))

            st = await self.request("GetStreamStatus")
            if st.get("ok"):
                self.state["streaming"] = bool(st["data"].get("outputActive", False))

            rp = await self.request("GetReplayBufferStatus")
            if rp.get("ok"):
                self.state["replay_active"] = bool(rp["data"].get("outputActive", False))

            inp = await self.request("GetInputList")
            if inp.get("ok"):
                names = [i.get("inputName", "") for i in (inp["data"].get("inputs") or []) if i.get("inputName")]
                self.state["inputs"] = names
                mutes: Dict[str, bool] = {}
                for name in names[:20]:
                    m = await self.request("GetInputMute", {"inputName": name})
                    if m.get("ok"):
                        mutes[name] = bool(m["data"].get("inputMuted", False))
                self.state["input_mutes"] = mutes
            await self._emit_state()
        except Exception:
            pass

    async def _handle_event(self, ev_type: str, data: Dict[str, Any]) -> None:
        changed = False
        if ev_type == "CurrentProgramSceneChanged":
            self.state["current_scene"] = data.get("sceneName", "")
            changed = True
        elif ev_type == "SceneListChanged":
            self.state["scenes"] = [s.get("sceneName", "") for s in reversed(data.get("scenes") or []) if s.get("sceneName")]
            changed = True
        elif ev_type == "RecordStateChanged":
            self.state["recording"] = bool(data.get("outputActive", False))
            changed = True
        elif ev_type == "StreamStateChanged":
            self.state["streaming"] = bool(data.get("outputActive", False))
            changed = True
        elif ev_type == "ReplayBufferStateChanged":
            self.state["replay_active"] = bool(data.get("outputActive", False))
            changed = True
        elif ev_type == "InputMuteStateChanged":
            name = data.get("inputName", "")
            if name:
                self.state.setdefault("input_mutes", {})[name] = bool(data.get("inputMuted", False))
                changed = True
        if changed:
            await self._emit_state()

    async def execute(self, action: Dict[str, Any]) -> Dict[str, Any]:
        mode = str(action.get("mode", "")).lower()
        if mode == "set_scene":
            return await self.request("SetCurrentProgramScene", {"sceneName": str(action.get("scene_name", ""))})
        if mode == "toggle_record":
            return await self.request("ToggleRecord")
        if mode == "start_record":
            return await self.request("StartRecord")
        if mode == "stop_record":
            return await self.request("StopRecord")
        if mode == "toggle_stream":
            return await self.request("ToggleStream")
        if mode == "start_stream":
            return await self.request("StartStream")
        if mode == "stop_stream":
            return await self.request("StopStream")
        if mode == "save_replay":
            return await self.request("SaveReplayBuffer")
        if mode == "toggle_replay":
            return await self.request("ToggleReplayBuffer")
        if mode == "toggle_mute":
            return await self.request("ToggleInputMute", {"inputName": str(action.get("input_name", ""))})
        if mode == "toggle_source":
            scene = str(action.get("scene_name") or self.state.get("current_scene") or "")
            source = str(action.get("source_name") or "")
            id_resp = await self.request("GetSceneItemId", {"sceneName": scene, "sourceName": source})
            if not id_resp.get("ok"):
                return id_resp
            item_id = id_resp["data"].get("sceneItemId")
            en_resp = await self.request("GetSceneItemEnabled", {"sceneName": scene, "sceneItemId": item_id})
            if not en_resp.get("ok"):
                return en_resp
            cur = bool(en_resp["data"].get("sceneItemEnabled", True))
            return await self.request(
                "SetSceneItemEnabled",
                {"sceneName": scene, "sceneItemId": item_id, "sceneItemEnabled": not cur},
            )
        return {"ok": False, "error": f"Unknown OBS mode: {mode}"}


obs_client = OBSClient()
