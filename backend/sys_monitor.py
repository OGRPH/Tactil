"""
Lightweight live Windows system telemetry (CPU %, RAM %, NVIDIA GPU %/Temp, Network Mbps).
"""

from __future__ import annotations

import shutil
import subprocess
import time
from typing import Any, Dict

import psutil


class SystemMonitor:
    """Polls CPU, RAM, Network, and optional NVIDIA GPU metrics with near-zero overhead."""

    def __init__(self) -> None:
        self._last_net = psutil.net_io_counters()
        self._last_net_ts = time.monotonic()
        self._nvidia_smi = shutil.which("nvidia-smi")
        self._last_gpu: Dict[str, Any] = {"gpu_pct": 0, "gpu_temp_c": 0, "gpu_available": False}
        self._last_gpu_ts = 0.0
        # Prime cpu_percent so first reading isn't 0
        psutil.cpu_percent(interval=None)

    def _poll_gpu(self) -> Dict[str, Any]:
        now = time.monotonic()
        if not self._nvidia_smi or (now - self._last_gpu_ts) < 2.0:
            return self._last_gpu
        self._last_gpu_ts = now
        try:
            out = subprocess.check_output(
                [
                    self._nvidia_smi,
                    "--query-gpu=utilization.gpu,temperature.gpu",
                    "--format=csv,noheader,nounits",
                ],
                creationflags=subprocess.CREATE_NO_WINDOW,
                timeout=1.0,
                text=True,
            ).strip()
            if out:
                first_line = out.splitlines()[0]
                parts = [p.strip() for p in first_line.split(",")]
                if len(parts) >= 2:
                    self._last_gpu = {
                        "gpu_pct": int(float(parts[0])),
                        "gpu_temp_c": int(float(parts[1])),
                        "gpu_available": True,
                    }
        except Exception:
            pass
        return self._last_gpu

    def snapshot(self) -> Dict[str, Any]:
        cpu_pct = int(round(psutil.cpu_percent(interval=None)))
        vm = psutil.virtual_memory()
        ram_pct = int(round(vm.percent))
        ram_used_gb = round(vm.used / (1024 ** 3), 1)
        ram_total_gb = round(vm.total / (1024 ** 3), 0)

        now = time.monotonic()
        net = psutil.net_io_counters()
        dt = max(0.1, now - self._last_net_ts)
        down_mbps = round(((net.bytes_recv - self._last_net.bytes_recv) * 8) / (dt * 1_000_000), 1)
        up_mbps = round(((net.bytes_sent - self._last_net.bytes_sent) * 8) / (dt * 1_000_000), 1)
        self._last_net = net
        self._last_net_ts = now

        gpu = self._poll_gpu()
        return {
            "cpu_pct": cpu_pct,
            "ram_pct": ram_pct,
            "ram_used_gb": ram_used_gb,
            "ram_total_gb": int(ram_total_gb),
            "gpu_pct": gpu["gpu_pct"],
            "gpu_temp_c": gpu["gpu_temp_c"],
            "gpu_available": gpu["gpu_available"],
            "net_down_mbps": max(0.0, down_mbps),
            "net_up_mbps": max(0.0, up_mbps),
        }


sys_monitor = SystemMonitor()
