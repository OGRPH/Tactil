"""
Sandboxed Plugin Runtime & Health Telemetry for Tactil.
Isolates third-party plugins in child processes communicating over newline-delimited
JSON-RPC (stdin/stdout), enforces Windows Job Object memory limits and kill-on-close,
tracks heartbeat latency, and auto-quarantines crash-looping plugins.
"""

from __future__ import annotations

import asyncio
import ctypes
import ctypes.wintypes as wintypes
import json
import logging
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger("tactil.plugins")

SUPPORTED_API_VERSION = "2.0"
VALID_PLUGIN_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{2,48}$")
ALLOWED_PERMISSIONS = {"read_telemetry", "notify", "actions", "network"}

# ---------- Windows Job Object Resource Caps ----------

JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x00000100
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
JOB_OBJECT_EXTENDED_LIMIT_INFO_CLASS = 9


class _IO_COUNTERS(ctypes.Structure):
    _fields_ = [
        ("ReadOperationCount", ctypes.c_uint64),
        ("WriteOperationCount", ctypes.c_uint64),
        ("OtherOperationCount", ctypes.c_uint64),
        ("ReadTransferCount", ctypes.c_uint64),
        ("WriteTransferCount", ctypes.c_uint64),
        ("OtherTransferCount", ctypes.c_uint64),
    ]


class _JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_int64),
        ("PerJobUserTimeLimit", ctypes.c_int64),
        ("LimitFlags", wintypes.DWORD),
        ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t),
        ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t),
        ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    ]


class _JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("BasicLimitInformation", _JOBOBJECT_BASIC_LIMIT_INFORMATION),
        ("IoInfo", _IO_COUNTERS),
        ("ProcessMemoryLimit", ctypes.c_size_t),
        ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t),
        ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


def _attach_windows_job_object(pid: int, max_memory_mb: int) -> Optional[int]:
    """Attach child process to a Windows Job Object with memory ceiling and kill-on-close."""
    if os.name != "nt":
        return None
    try:
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.CreateJobObjectW.restype = wintypes.HANDLE
        k32.CreateJobObjectW.argtypes = [wintypes.LPVOID, wintypes.LPCWSTR]
        k32.SetInformationJobObject.restype = wintypes.BOOL
        k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD]
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k32.AssignProcessToJobObject.restype = wintypes.BOOL
        k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        k32.CloseHandle.argtypes = [wintypes.HANDLE]

        job = k32.CreateJobObjectW(None, None)
        if not job:
            return None

        info = _JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        info.BasicLimitInformation.LimitFlags = (
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY
        )
        info.ProcessMemoryLimit = max(32, min(1024, int(max_memory_mb or 128))) * 1024 * 1024

        ok = k32.SetInformationJobObject(
            job,
            JOB_OBJECT_EXTENDED_LIMIT_INFO_CLASS,
            ctypes.byref(info),
            ctypes.sizeof(info),
        )
        if not ok:
            k32.CloseHandle(job)
            return None

        # PROCESS_SET_QUOTA (0x0100) | PROCESS_TERMINATE (0x0001)
        proc_handle = k32.OpenProcess(0x0101, False, int(pid))
        if not proc_handle:
            k32.CloseHandle(job)
            return None
        try:
            assigned = k32.AssignProcessToJobObject(job, proc_handle)
            if not assigned:
                k32.CloseHandle(job)
                return None
        finally:
            k32.CloseHandle(proc_handle)
        return int(job)
    except Exception as exc:
        logger.debug("Job Object attachment skipped: %s", exc)
        return None


def _close_windows_handle(handle: Optional[int]) -> None:
    if handle and os.name == "nt":
        try:
            ctypes.WinDLL("kernel32").CloseHandle(wintypes.HANDLE(handle))
        except Exception:
            pass


# ---------- Sample Built-In Plugin Seeding ----------

_SAMPLE_PLUGIN_MANIFEST = {
    "id": "hello_sandbox",
    "name": "Hello Sandbox (Sample Plugin)",
    "version": "1.0.0",
    "api_version": "2.0",
    "entry": "worker.py",
    "description": "Reference sandboxed JSON-RPC plugin demonstrating isolated execution & health telemetry.",
    "permissions": ["notify"],
    "max_memory_mb": 64,
    "actions": [
        {"id": "greet", "label": "Say Hello"},
        {"id": "echo_time", "label": "Echo Host UTC Time"},
    ],
}

_SAMPLE_PLUGIN_CODE = '''"""Tactil Reference Sandboxed Plugin Worker (JSON-RPC over stdio)."""
import datetime
import json
import sys


def handle_request(req):
    method = req.get("method")
    params = req.get("params") or {}
    if method == "ping":
        return {"ok": True, "pong": True}
    if method == "invoke":
        cmd = params.get("command") or "greet"
        if cmd == "echo_time":
            return {"ok": True, "message": f"UTC: {datetime.datetime.now(datetime.timezone.utc).strftime('%H:%M:%S')}"}
        name = params.get("name") or "Tactil"
        return {"ok": True, "message": f"Hello from sandboxed plugin, {name}!"}
    if method == "shutdown":
        return {"ok": True, "bye": True}
    return {"ok": False, "error": f"Unknown method: {method}"}


for raw in sys.stdin:
    line = raw.strip()
    if not line:
        continue
    try:
        req = json.loads(line)
        rid = req.get("id")
        res = handle_request(req)
        sys.stdout.write(json.dumps({"id": rid, "result": res}) + "\\n")
        sys.stdout.flush()
        if req.get("method") == "shutdown":
            break
    except Exception as exc:
        sys.stdout.write(json.dumps({"id": None, "result": {"ok": False, "error": str(exc)}}) + "\\n")
        sys.stdout.flush()
'''


class PluginWorker:
    """Manages one isolated child-process plugin worker."""

    def __init__(self, plugin_dir: Path, manifest: Dict[str, Any]) -> None:
        self.plugin_dir = plugin_dir
        self.manifest = manifest
        self.plugin_id = str(manifest["id"])
        self.process: Optional[asyncio.subprocess.Process] = None
        self.job_handle: Optional[int] = None
        self.status: str = "stopped"  # stopped | running | quarantined | incompatible
        self.last_error: str = ""
        self.heartbeat_ms: Optional[float] = None
        self.crash_timestamps: List[float] = []
        self._req_counter: int = 0
        self._rpc_lock = asyncio.Lock()

        if str(manifest.get("api_version") or "") != SUPPORTED_API_VERSION:
            self.status = "incompatible"
            self.last_error = f"Requires API {manifest.get('api_version')}, host supports {SUPPORTED_API_VERSION}"

    @property
    def compatible(self) -> bool:
        return str(self.manifest.get("api_version") or "") == SUPPORTED_API_VERSION

    def _record_crash(self, reason: str) -> None:
        now = time.monotonic()
        self.crash_timestamps = [t for t in self.crash_timestamps if now - t < 60.0]
        self.crash_timestamps.append(now)
        self.last_error = reason
        if len(self.crash_timestamps) >= 3:
            self.status = "quarantined"
            self.last_error = f"Quarantined after 3 crashes in 60s ({reason})"
        else:
            self.status = "stopped"

    async def start(self) -> Dict[str, Any]:
        if not self.compatible:
            return {"ok": False, "error": self.last_error}
        if self.process and self.process.returncode is None:
            return {"ok": True, "status": "running", "pid": self.process.pid}

        entry_rel = str(self.manifest.get("entry") or "worker.py")
        entry_path = (self.plugin_dir / entry_rel).resolve()
        try:
            entry_path.relative_to(self.plugin_dir.resolve())
        except ValueError:
            self.last_error = "Invalid plugin entry path"
            return {"ok": False, "error": self.last_error}
        if not entry_path.is_file():
            self.last_error = f"Entry file missing: {entry_rel}"
            return {"ok": False, "error": self.last_error}

        # Sanitized environment (strip sensitive host tokens/env vars)
        safe_env = {
            "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
            "PATH": os.environ.get("PATH", ""),
            "PYTHONIOENCODING": "utf-8",
            "TACTIL_PLUGIN_ID": self.plugin_id,
            "TACTIL_PLUGIN_PERMISSIONS": ",".join(self.manifest.get("permissions") or []),
        }
        python_exe = sys.executable if not getattr(sys, "frozen", False) else "python"

        try:
            self.process = await asyncio.create_subprocess_exec(
                python_exe,
                "-u",
                str(entry_path),
                cwd=str(self.plugin_dir),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env=safe_env,
            )
            max_mem = int(self.manifest.get("max_memory_mb") or 128)
            self.job_handle = _attach_windows_job_object(self.process.pid, max_mem)
            self.status = "running"
            self.last_error = ""
            ping_res = await self.rpc("ping", {}, timeout_s=3.0)
            if not ping_res.get("ok"):
                await self.stop()
                self._record_crash(ping_res.get("error") or "Handshake ping failed")
                return {"ok": False, "error": self.last_error}
            return {"ok": True, "status": "running", "pid": self.process.pid, "heartbeat_ms": self.heartbeat_ms}
        except Exception as exc:
            self._record_crash(str(exc))
            return {"ok": False, "error": str(exc)}

    async def stop(self) -> Dict[str, Any]:
        proc = self.process
        self.process = None
        if proc and proc.returncode is None:
            try:
                if proc.stdin:
                    proc.stdin.write((json.dumps({"id": 0, "method": "shutdown", "params": {}}) + "\n").encode("utf-8"))
                    await proc.stdin.drain()
                await asyncio.wait_for(proc.wait(), timeout=1.2)
            except Exception:
                try:
                    proc.kill()
                    await proc.wait()
                except Exception:
                    pass
        _close_windows_handle(self.job_handle)
        self.job_handle = None
        if self.status == "running":
            self.status = "stopped"
        self.heartbeat_ms = None
        return {"ok": True, "status": self.status}

    async def rpc(self, method: str, params: Dict[str, Any], timeout_s: float = 4.0) -> Dict[str, Any]:
        if not self.process or self.process.returncode is not None or not self.process.stdin or not self.process.stdout:
            return {"ok": False, "error": f"Plugin '{self.plugin_id}' is not running"}

        async with self._rpc_lock:
            self._req_counter += 1
            rid = self._req_counter
            payload = json.dumps({"id": rid, "method": method, "params": params}) + "\n"
            t0 = time.monotonic()
            try:
                self.process.stdin.write(payload.encode("utf-8"))
                await self.process.stdin.drain()
                raw_line = await asyncio.wait_for(self.process.stdout.readline(), timeout=timeout_s)
                if not raw_line:
                    await self.stop()
                    self._record_crash("Worker closed stdout unexpectedly")
                    return {"ok": False, "error": self.last_error}
                elapsed = round((time.monotonic() - t0) * 1000.0, 2)
                if method == "ping":
                    self.heartbeat_ms = elapsed
                parsed = json.loads(raw_line.decode("utf-8", errors="replace"))
                res = parsed.get("result")
                if isinstance(res, dict):
                    res.setdefault("duration_ms", elapsed)
                    return res
                return {"ok": True, "value": res, "duration_ms": elapsed}
            except asyncio.TimeoutError:
                await self.stop()
                self._record_crash(f"RPC '{method}' timed out after {timeout_s}s")
                return {"ok": False, "error": self.last_error}
            except Exception as exc:
                await self.stop()
                self._record_crash(str(exc))
                return {"ok": False, "error": str(exc)}

    def summary(self) -> Dict[str, Any]:
        running = bool(self.process and self.process.returncode is None)
        if not running and self.status == "running":
            self.status = "stopped"
        return {
            "id": self.plugin_id,
            "name": str(self.manifest.get("name") or self.plugin_id),
            "version": str(self.manifest.get("version") or "1.0.0"),
            "api_version": str(self.manifest.get("api_version") or "?"),
            "compatible": self.compatible,
            "description": str(self.manifest.get("description") or ""),
            "permissions": [p for p in (self.manifest.get("permissions") or []) if p in ALLOWED_PERMISSIONS],
            "max_memory_mb": int(self.manifest.get("max_memory_mb") or 128),
            "job_object_capped": bool(self.job_handle),
            "actions": self.manifest.get("actions") or [],
            "status": self.status,
            "pid": self.process.pid if running else None,
            "heartbeat_ms": self.heartbeat_ms,
            "crashes_last_min": len(self.crash_timestamps),
            "last_error": self.last_error,
        }


class PluginSupervisor:
    """Discovers, supervises, and routes actions to sandboxed plugin workers."""

    def __init__(self, plugins_dir: Path) -> None:
        self.plugins_dir = plugins_dir
        self.workers: Dict[str, PluginWorker] = {}
        self._ensure_sample_plugin()
        self.rescan()

    def _ensure_sample_plugin(self) -> None:
        try:
            self.plugins_dir.mkdir(parents=True, exist_ok=True)
            sample_dir = self.plugins_dir / "hello_sandbox"
            manifest_path = sample_dir / "plugin.json"
            if not manifest_path.exists():
                sample_dir.mkdir(parents=True, exist_ok=True)
                manifest_path.write_text(json.dumps(_SAMPLE_PLUGIN_MANIFEST, indent=2), encoding="utf-8")
                (sample_dir / "worker.py").write_text(_SAMPLE_PLUGIN_CODE, encoding="utf-8")
        except Exception:
            pass

    def rescan(self) -> List[Dict[str, Any]]:
        self.plugins_dir.mkdir(parents=True, exist_ok=True)
        discovered: set[str] = set()
        for child in sorted(self.plugins_dir.iterdir()):
            if not child.is_dir():
                continue
            manifest_path = child / "plugin.json"
            if not manifest_path.is_file():
                continue
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                pid = str(manifest.get("id") or child.name).strip()
                if not VALID_PLUGIN_ID_RE.match(pid):
                    continue
                manifest["id"] = pid
                discovered.add(pid)
                if pid not in self.workers:
                    self.workers[pid] = PluginWorker(child, manifest)
            except Exception as exc:
                logger.warning("Skipping invalid plugin %s: %s", child.name, exc)
        return self.list_plugins()

    def list_plugins(self) -> List[Dict[str, Any]]:
        return [w.summary() for _, w in sorted(self.workers.items())]

    async def start_plugin(self, plugin_id: str) -> Dict[str, Any]:
        if os.environ.get("TACTIL_SAFE_MODE") == "1":
            return {"ok": False, "error": "Plugins are disabled in Safe Mode (--safe-mode)"}
        worker = self.workers.get(plugin_id)
        if not worker:
            return {"ok": False, "error": f"Plugin '{plugin_id}' not found"}
        if worker.status == "quarantined":
            worker.crash_timestamps.clear()
            worker.status = "stopped"
        return await worker.start()

    async def stop_plugin(self, plugin_id: str) -> Dict[str, Any]:
        worker = self.workers.get(plugin_id)
        if not worker:
            return {"ok": False, "error": f"Plugin '{plugin_id}' not found"}
        return await worker.stop()

    async def invoke_plugin(self, plugin_id: str, command: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        if os.environ.get("TACTIL_SAFE_MODE") == "1":
            return {"ok": False, "error": "Plugins are disabled in Safe Mode (--safe-mode)"}
        worker = self.workers.get(plugin_id)
        if not worker:
            return {"ok": False, "error": f"Plugin '{plugin_id}' not found"}
        if worker.status == "quarantined":
            return {"ok": False, "error": worker.last_error or "Plugin is quarantined"}
        if worker.status != "running":
            start_res = await worker.start()
            if not start_res.get("ok"):
                return start_res
        payload = dict(params or {})
        payload["command"] = command or "greet"
        return await worker.rpc("invoke", payload)

    async def stop_all(self) -> None:
        for worker in list(self.workers.values()):
            await worker.stop()
