"""
Built-in Soundboard Audio Clip Player using soundfile + sounddevice.
Supports MP3, WAV, OGG, and FLAC clips routed to default output or any specific Windows
playback device (such as VB-Cable Input for Discord), with optional local monitoring and Stop All.
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import sounddevice as sd
import soundfile as sf

from backend import win_audio
from backend.config_store import DATA_DIR

logger = logging.getLogger("tactil.soundboard")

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

    @staticmethod
    def _apply_fades(data: np.ndarray, samplerate: int, fade_in_ms: int, fade_out_ms: int) -> np.ndarray:
        total = len(data)
        if total <= 1:
            return data
        out = data.copy()
        if fade_in_ms > 0:
            n_in = min(total // 2, max(1, int(samplerate * (fade_in_ms / 1000.0))))
            ramp = np.linspace(0.0, 1.0, n_in, dtype=np.float32)[:, None]
            out[:n_in] *= ramp
        if fade_out_ms > 0:
            n_out = min(total // 2, max(1, int(samplerate * (fade_out_ms / 1000.0))))
            ramp = np.linspace(1.0, 0.0, n_out, dtype=np.float32)[:, None]
            out[-n_out:] *= ramp
        return out

    @staticmethod
    def _parse_duck_apps(duck_apps: Any) -> List[str]:
        if isinstance(duck_apps, str):
            return [s.strip() for s in duck_apps.split(",") if s.strip()]
        if isinstance(duck_apps, list):
            return [str(s).strip() for s in duck_apps if str(s).strip()]
        return []

    def _play_on_device(
        self,
        data: np.ndarray,
        samplerate: int,
        device_idx: Optional[int],
        duck_restore: Optional[List[Tuple[str, int]]] = None,
        duck_release_ms: int = 350,
    ) -> None:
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

        def _open_stream(target_dev: Optional[int]) -> sd.OutputStream:
            return sd.OutputStream(
                samplerate=samplerate,
                channels=channels,
                dtype="float32",
                device=target_dev,
                callback=callback,
                finished_callback=finished,
            )

        try:
            stream = _open_stream(device_idx)
        except Exception as exc:
            if device_idx is not None:
                logger.warning("Audio output device %s failed (%s); falling back to default output", device_idx, exc)
                try:
                    stream = _open_stream(None)
                except Exception as fallback_exc:
                    logger.warning("Fallback default audio output failed: %s", fallback_exc)
                    self._restore_ducked_apps(duck_restore, 0)
                    return
            else:
                logger.warning("Default audio output failed: %s", exc)
                self._restore_ducked_apps(duck_restore, 0)
                return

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
            if duck_restore:
                self._restore_ducked_apps(duck_restore, duck_release_ms)

    @staticmethod
    def _duck_target_apps(apps: List[str], duck_pct: int) -> List[Tuple[str, int]]:
        if not apps:
            return []
        ratio = max(0.05, min(0.95, duck_pct / 100.0))
        restored: List[Tuple[str, int]] = []
        try:
            sessions = win_audio.list_audio_sessions()
            for app_q in apps:
                ql = app_q.lower()
                for s in sessions:
                    proc = str(s.get("process") or "")
                    if proc.lower() == ql or proc.lower() == f"{ql}.exe" or ql in proc.lower():
                        orig_vol = int(s.get("volume", 100))
                        ducked = max(1, int(round(orig_vol * ratio)))
                        if ducked < orig_vol:
                            win_audio.set_app_volume(proc, ducked)
                            restored.append((proc, orig_vol))
                        break
        except Exception as exc:
            logger.debug("App ducking skipped: %s", exc)
        return restored

    @staticmethod
    def _restore_ducked_apps(restored: Optional[List[Tuple[str, int]]], release_ms: int) -> None:
        if not restored:
            return
        if release_ms > 0:
            time.sleep(min(2.0, release_ms / 1000.0))
        for proc, orig_vol in restored:
            try:
                win_audio.set_app_volume(proc, orig_vol)
            except Exception:
                pass

    def play_clip(
        self,
        filename: str,
        volume: float = 1.0,
        device: str = "",
        also_monitor: bool = False,
        stop_previous: bool = False,
        fade_in_ms: int = 0,
        fade_out_ms: int = 0,
        duck_apps: Any = None,
        duck_pct: int = 35,
        duck_release_ms: int = 350,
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
        if fade_in_ms > 0 or fade_out_ms > 0:
            data = self._apply_fades(data, sr, max(0, min(5000, int(fade_in_ms))), max(0, min(5000, int(fade_out_ms))))

        warning = ""
        primary_dev = self._resolve_device_index(device)
        if device.strip() and primary_dev is None:
            warning = f"Audio device '{device.strip()}' disconnected — played on Default Output"
            logger.warning(warning)

        duck_list = self._parse_duck_apps(duck_apps)
        duck_restore = self._duck_target_apps(duck_list, duck_pct) if duck_list else None

        threading.Thread(
            target=self._play_on_device,
            args=(data, sr, primary_dev, duck_restore, duck_release_ms),
            daemon=True,
        ).start()

        if also_monitor and primary_dev is not None:
            threading.Thread(target=self._play_on_device, args=(data, sr, None, None, 0), daemon=True).start()

        res: Dict[str, Any] = {"ok": True, "playing": safe}
        if warning:
            res["warning"] = warning
        return res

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
