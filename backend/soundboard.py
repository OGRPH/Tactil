"""
Built-in Soundboard Audio Clip Player using soundfile + sounddevice.
Supports MP3, WAV, OGG, and FLAC clips routed to default output or any specific Windows
playback device (such as VB-Cable Input for Discord), with optional local monitoring and Stop All.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import sounddevice as sd
import soundfile as sf

from backend.config_store import DATA_DIR

SOUNDS_DIR = DATA_DIR / "sounds"
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".ogg", ".flac"}
MAX_AUDIO_BYTES = 20 * 1024 * 1024  # 20 MB


class SoundboardPlayer:
    """Manages non-blocking concurrent audio clip playback."""

    def __init__(self) -> None:
        SOUNDS_DIR.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._active_streams: List[sd.OutputStream] = []

    def list_clips(self) -> List[Dict[str, Any]]:
        SOUNDS_DIR.mkdir(parents=True, exist_ok=True)
        clips = []
        for p in sorted(SOUNDS_DIR.iterdir(), key=lambda x: x.stat().st_mtime, reverse=True):
            if p.is_file() and p.suffix.lower() in ALLOWED_AUDIO_EXTS:
                clips.append({"filename": p.name, "size_kb": round(p.stat().st_size / 1024, 1)})
        return clips

    @staticmethod
    def list_output_devices() -> List[Dict[str, Any]]:
        devices: List[Dict[str, Any]] = []
        try:
            default_out = sd.default.device[1]
            seen_names = set()
            for idx, info in enumerate(sd.query_devices()):
                if info.get("max_output_channels", 0) <= 0:
                    continue
                name = str(info.get("name", f"Device {idx}"))
                # Prefer WASAPI / DirectSound unique entries
                if name in seen_names:
                    continue
                seen_names.add(name)
                devices.append(
                    {
                        "index": idx,
                        "name": name,
                        "is_default": idx == default_out,
                    }
                )
        except Exception:
            pass
        return devices

    @staticmethod
    def _resolve_device_index(device_name_or_idx: Any) -> Optional[int]:
        if device_name_or_idx is None or str(device_name_or_idx).strip() == "":
            return None
        raw = str(device_name_or_idx).strip()
        if raw.isdigit():
            return int(raw)
        lower = raw.lower()
        for idx, info in enumerate(sd.query_devices()):
            if info.get("max_output_channels", 0) > 0 and lower in str(info.get("name", "")).lower():
                return idx
        return None

    def _play_on_device(self, data: np.ndarray, samplerate: int, device_idx: Optional[int]) -> None:
        channels = data.shape[1] if data.ndim > 1 else 1
        pos = [0]
        total = len(data)
        done_event = threading.Event()

        def callback(outdata, frames, _time_info, _status):
            start = pos[0]
            end = start + frames
            chunk = data[start:end]
            if len(chunk) < frames:
                outdata[: len(chunk)] = chunk if chunk.ndim > 1 else chunk[:, None]
                outdata[len(chunk) :] = 0
                pos[0] = total
                raise sd.CallbackStop()
            outdata[:] = chunk if chunk.ndim > 1 else chunk[:, None]
            pos[0] = end

        def finished():
            done_event.set()

        stream = sd.OutputStream(
            samplerate=samplerate,
            channels=channels,
            dtype="float32",
            device=device_idx,
            callback=callback,
            finished_callback=finished,
        )
        with self._lock:
            self._active_streams.append(stream)
        try:
            stream.start()
            done_event.wait()
        finally:
            try:
                stream.close()
            except Exception:
                pass
            with self._lock:
                if stream in self._active_streams:
                    self._active_streams.remove(stream)

    def play_clip(
        self,
        filename: str,
        volume: float = 1.0,
        device: str = "",
        also_monitor: bool = False,
        stop_previous: bool = False,
    ) -> Dict[str, Any]:
        safe = Path(filename).name
        path = SOUNDS_DIR / safe
        if not path.exists() or not path.is_file():
            return {"ok": False, "error": f"Sound clip not found: {safe}"}

        if stop_previous:
            self.stop_all()

        data, sr = sf.read(str(path), dtype="float32", always_2d=True)
        gain = max(0.0, min(2.0, float(volume)))
        if gain != 1.0:
            data = np.clip(data * gain, -1.0, 1.0)

        primary_dev = self._resolve_device_index(device)
        threading.Thread(target=self._play_on_device, args=(data, sr, primary_dev), daemon=True).start()

        if also_monitor and primary_dev is not None:
            threading.Thread(target=self._play_on_device, args=(data, sr, None), daemon=True).start()

        return {"ok": True, "playing": safe}

    def stop_all(self) -> Dict[str, Any]:
        with self._lock:
            streams = list(self._active_streams)
            self._active_streams.clear()
        for s in streams:
            try:
                s.abort()
                s.close()
            except Exception:
                pass
        return {"ok": True, "stopped": len(streams)}


soundboard = SoundboardPlayer()
