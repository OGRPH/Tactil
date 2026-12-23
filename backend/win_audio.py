"""
Windows Core Audio (WASAPI) control:
- Master playback volume & mute state
- Default microphone mute state & toggle
- Active playback device enumeration & instant default output switching (IPolicyConfig COM)
"""

from __future__ import annotations

import ctypes
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from typing import Any, Callable, Dict, List, Optional, TypeVar

import comtypes
from comtypes import CLSCTX_ALL, COMMETHOD, GUID, HRESULT, IUnknown
from ctypes import POINTER, c_int, c_void_p, c_wchar_p

from backend.win_input import send_media_key

_T = TypeVar("_T")


def _init_com_worker() -> None:
    try:
        comtypes.CoInitializeEx(comtypes.COINIT_MULTITHREADED)
    except OSError:
        comtypes.CoInitialize()


# All Windows Core Audio COM calls run on a single dedicated STA thread so COM pointers
# are never created on one thread and released on another.
_AUDIO_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="glassdeck-com", initializer=_init_com_worker)


def _run_com(fn: Callable[..., _T], *args: Any, **kwargs: Any) -> _T:
    def _wrapped() -> _T:
        try:
            return fn(*args, **kwargs)
        finally:
            import gc
            gc.collect(0)
    return _AUDIO_EXECUTOR.submit(_wrapped).result()

# Windows Core Audio COM constants
E_RENDER = 0
E_CAPTURE = 1
E_CONSOLE = 0
E_MULTIMEDIA = 1
E_COMMUNICATIONS = 2
DEVICE_STATE_ACTIVE = 0x00000001

CLSID_POLICY_CONFIG = GUID("{870AF99C-171D-4F9E-AF0D-E63DF40C2BC9}")
IID_IPOLICY_CONFIG = GUID("{F8679F50-850A-41CF-9C72-430F290290C8}")


class IPolicyConfig(IUnknown):
    """Windows PolicyConfig COM interface for switching default audio playback devices."""

    _iid_ = IID_IPOLICY_CONFIG
    _methods_ = [
        COMMETHOD([], HRESULT, "GetMixFormat", (["in"], c_wchar_p, "pszDeviceName"), (["out"], POINTER(c_void_p), "ppFormat")),
        COMMETHOD([], HRESULT, "GetDeviceFormat", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_int, "bDefault"), (["out"], POINTER(c_void_p), "ppFormat")),
        COMMETHOD([], HRESULT, "ResetDeviceFormat", (["in"], c_wchar_p, "pszDeviceName")),
        COMMETHOD([], HRESULT, "SetDeviceFormat", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_void_p, "pEndpointFormat"), (["in"], c_void_p, "pMixFormat")),
        COMMETHOD([], HRESULT, "GetProcessingPeriod", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_int, "bDefault"), (["out"], POINTER(c_void_p), "pmftDefaultPeriod"), (["out"], POINTER(c_void_p), "pmftMinimumPeriod")),
        COMMETHOD([], HRESULT, "SetProcessingPeriod", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_void_p, "pmftPeriod")),
        COMMETHOD([], HRESULT, "GetShareMode", (["in"], c_wchar_p, "pszDeviceName"), (["out"], POINTER(c_void_p), "pMode")),
        COMMETHOD([], HRESULT, "SetShareMode", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_void_p, "pMode")),
        COMMETHOD([], HRESULT, "GetPropertyValue", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_void_p, "key"), (["out"], POINTER(c_void_p), "pv")),
        COMMETHOD([], HRESULT, "SetPropertyValue", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_void_p, "key"), (["in"], c_void_p, "pv")),
        COMMETHOD([], HRESULT, "SetDefaultEndpoint", (["in"], c_wchar_p, "wszDeviceId"), (["in"], c_int, "role")),
        COMMETHOD([], HRESULT, "SetEndpointVisibility", (["in"], c_wchar_p, "wszDeviceId"), (["in"], c_int, "bVisible")),
    ]


@contextmanager
def _com_context():
    """No-op context on the dedicated COM worker thread (already CoInitialized)."""
    yield


def _get_endpoint_volume(data_flow: int = E_RENDER):
    """Return IAudioEndpointVolume for default playback (E_RENDER) or microphone (E_CAPTURE)."""
    from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume

    enumerator = AudioUtilities.GetDeviceEnumerator()
    endpoint = enumerator.GetDefaultAudioEndpoint(data_flow, E_MULTIMEDIA)
    interface = endpoint.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return ctypes.cast(interface, POINTER(IAudioEndpointVolume))


def _get_audio_state_impl() -> Dict[str, Any]:
    """Read current master volume (0-100), master mute, mic mute, and default output device name."""
    state: Dict[str, Any] = {
        "master_volume": 0,
        "master_muted": False,
        "mic_muted": False,
        "output_device": "",
        "output_device_id": "",
        "available": False,
    }
    try:
        try:
            spk = _get_endpoint_volume(E_RENDER)
            state["master_volume"] = int(round(spk.GetMasterVolumeLevelScalar() * 100))
            state["master_muted"] = bool(spk.GetMute())
            state["available"] = True
        except Exception:
            pass

        try:
            mic = _get_endpoint_volume(E_CAPTURE)
            state["mic_muted"] = bool(mic.GetMute())
        except Exception:
            pass

        try:
            from pycaw.pycaw import AudioUtilities

            enumerator = AudioUtilities.GetDeviceEnumerator()
            default_out = enumerator.GetDefaultAudioEndpoint(E_RENDER, E_MULTIMEDIA)
            dev = AudioUtilities.CreateDevice(default_out)
            if dev:
                state["output_device"] = dev.FriendlyName or ""
                state["output_device_id"] = dev.id or ""
        except Exception:
            pass
    except Exception:
        pass
    return state


def get_audio_state() -> Dict[str, Any]:
    return _run_com(_get_audio_state_impl)


def _adjust_master_volume_impl(delta_percent: int) -> Dict[str, Any]:
    try:
        spk = _get_endpoint_volume(E_RENDER)
        current = spk.GetMasterVolumeLevelScalar()
        target = max(0.0, min(1.0, current + (delta_percent / 100.0)))
        spk.SetMasterVolumeLevelScalar(target, None)
        if target > 0 and spk.GetMute():
            spk.SetMute(0, None)
        return {"ok": True, "master_volume": int(round(target * 100)), "master_muted": False}
    except Exception:
        send_media_key("volumeup" if delta_percent >= 0 else "volumedown")
        return {"ok": True, "fallback": True}


def adjust_master_volume(delta_percent: int) -> Dict[str, Any]:
    """Adjust master volume up/down by `delta_percent` (-100 to +100)."""
    return _run_com(_adjust_master_volume_impl, delta_percent)


def _set_master_volume_impl(percent: int) -> Dict[str, Any]:
    target = max(0.0, min(1.0, percent / 100.0))
    spk = _get_endpoint_volume(E_RENDER)
    spk.SetMasterVolumeLevelScalar(target, None)
    return {"ok": True, "master_volume": int(round(target * 100))}


def set_master_volume(percent: int) -> Dict[str, Any]:
    """Set master volume to an exact percentage (0-100)."""
    return _run_com(_set_master_volume_impl, percent)


def _set_master_mute_impl(mode: str = "toggle") -> Dict[str, Any]:
    try:
        spk = _get_endpoint_volume(E_RENDER)
        current = bool(spk.GetMute())
        if mode == "mute":
            new_val = True
        elif mode == "unmute":
            new_val = False
        else:
            new_val = not current
        spk.SetMute(1 if new_val else 0, None)
        return {"ok": True, "master_muted": new_val}
    except Exception:
        send_media_key("volumemute")
        return {"ok": True, "fallback": True}


def set_master_mute(mode: str = "toggle") -> Dict[str, Any]:
    """Mute, unmute, or toggle master audio output."""
    return _run_com(_set_master_mute_impl, mode)


def _set_mic_mute_impl(mode: str = "toggle") -> Dict[str, Any]:
    mic = _get_endpoint_volume(E_CAPTURE)
    current = bool(mic.GetMute())
    if mode == "mute":
        new_val = True
    elif mode == "unmute":
        new_val = False
    else:
        new_val = not current
    mic.SetMute(1 if new_val else 0, None)
    return {"ok": True, "mic_muted": new_val}


def set_mic_mute(mode: str = "toggle") -> Dict[str, Any]:
    """Mute, unmute, or toggle default Windows microphone."""
    return _run_com(_set_mic_mute_impl, mode)


def _list_output_devices_impl() -> List[Dict[str, Any]]:
    devices: List[Dict[str, Any]] = []
    try:
        from pycaw.pycaw import AudioUtilities

        enumerator = AudioUtilities.GetDeviceEnumerator()
        default_id = ""
        try:
            default_ep = enumerator.GetDefaultAudioEndpoint(E_RENDER, E_MULTIMEDIA)
            default_dev = AudioUtilities.CreateDevice(default_ep)
            if default_dev:
                default_id = default_dev.id or ""
        except Exception:
            pass

        collection = enumerator.EnumAudioEndpoints(E_RENDER, DEVICE_STATE_ACTIVE)
        count = collection.GetCount()
        for i in range(count):
            ep = collection.Item(i)
            dev = AudioUtilities.CreateDevice(ep)
            if dev and dev.id:
                devices.append(
                    {
                        "id": dev.id,
                        "name": dev.FriendlyName or dev.id,
                        "is_default": dev.id == default_id,
                    }
                )
    except Exception:
        pass
    return devices


def list_output_devices() -> List[Dict[str, Any]]:
    """List active Windows audio playback (output) devices."""
    return _run_com(_list_output_devices_impl)


def _set_default_output_device_impl(device_id_or_name: str) -> Dict[str, Any]:
    target_id = device_id_or_name.strip()
    if not target_id:
        return {"ok": False, "error": "No audio device specified"}

    devices = _list_output_devices_impl()
    matched = None
    for d in devices:
        if d["id"] == target_id:
            matched = d
            break
    if not matched:
        lower = target_id.lower()
        for d in devices:
            if lower in d["name"].lower():
                matched = d
                break

    if not matched:
        return {"ok": False, "error": f"Audio device not found: {device_id_or_name}"}

    policy = comtypes.CoCreateInstance(
        CLSID_POLICY_CONFIG,
        interface=IPolicyConfig,
        clsctx=CLSCTX_ALL,
    )
    for role in (E_CONSOLE, E_MULTIMEDIA, E_COMMUNICATIONS):
        policy.SetDefaultEndpoint(matched["id"], role)

    return {"ok": True, "output_device": matched["name"], "output_device_id": matched["id"]}


def set_default_output_device(device_id_or_name: str) -> Dict[str, Any]:
    """
    Switch the default Windows audio playback device (Console, Multimedia, Communications).
    Accepts either the exact device ID or a case-insensitive substring of the FriendlyName.
    """
    return _run_com(_set_default_output_device_impl, device_id_or_name)


def cycle_output_device(device_ids: Optional[List[str]] = None) -> Dict[str, Any]:
    """Cycle to the next active playback device (optionally restricted to `device_ids`)."""
    def _cycle() -> Dict[str, Any]:
        devices = _list_output_devices_impl()
        if device_ids:
            filtered = [d for d in devices if d["id"] in device_ids or any(x.lower() in d["name"].lower() for x in device_ids)]
            if filtered:
                devices = filtered
        if not devices:
            return {"ok": False, "error": "No active audio output devices found"}
        current_idx = next((i for i, d in enumerate(devices) if d["is_default"]), -1)
        next_dev = devices[(current_idx + 1) % len(devices)]
        return _set_default_output_device_impl(next_dev["id"])

    return _run_com(_cycle)


# ---------- Per-Application Volume Mixer (WASAPI Audio Sessions) ----------


def _resolve_target_process(app_name: str) -> str:
    cleaned = (app_name or "").strip()
    if cleaned.lower() in ("__active__", "active", "foreground"):
        from backend.win_window import get_foreground_app

        fg = get_foreground_app()
        return (fg.get("process") or "").strip()
    return cleaned


def _list_audio_sessions_impl() -> List[Dict[str, Any]]:
    from pycaw.pycaw import AudioUtilities

    sessions = AudioUtilities.GetAllSessions()
    by_proc: Dict[str, Dict[str, Any]] = {}
    for s in sessions:
        if not s.Process:
            continue
        try:
            name = s.Process.name()
            vol = s.SimpleAudioVolume
            lvl = int(round(vol.GetMasterVolume() * 100))
            muted = bool(vol.GetMute())
            key = name.lower()
            if key not in by_proc:
                by_proc[key] = {"process": name, "volume": lvl, "muted": muted}
        except Exception:
            continue
    return sorted(by_proc.values(), key=lambda x: x["process"].lower())


def list_audio_sessions() -> List[Dict[str, Any]]:
    """List Windows applications that currently have active WASAPI audio sessions."""
    return _run_com(_list_audio_sessions_impl)


def _match_sessions(target_proc: str):
    from pycaw.pycaw import AudioUtilities

    q = target_proc.lower()
    if not q:
        return []
    matched = []
    for s in AudioUtilities.GetAllSessions():
        if not s.Process:
            continue
        try:
            pname = s.Process.name().lower()
            if pname == q or pname == f"{q}.exe" or q in pname:
                matched.append(s)
        except Exception:
            continue
    return matched


def _adjust_app_volume_impl(app_name: str, delta_percent: int) -> Dict[str, Any]:
    target_proc = _resolve_target_process(app_name)
    sessions = _match_sessions(target_proc)
    if not sessions:
        return {"ok": False, "error": f"No active audio session for {target_proc or app_name}"}
    final_pct = 0
    for s in sessions:
        vol = s.SimpleAudioVolume
        cur = vol.GetMasterVolume()
        nxt = max(0.0, min(1.0, cur + (delta_percent / 100.0)))
        vol.SetMasterVolume(nxt, None)
        if nxt > 0 and vol.GetMute():
            vol.SetMute(0, None)
        final_pct = int(round(nxt * 100))
    return {"ok": True, "process": target_proc, "volume": final_pct, "muted": False}


def adjust_app_volume(app_name: str, delta_percent: int) -> Dict[str, Any]:
    return _run_com(_adjust_app_volume_impl, app_name, delta_percent)


def _set_app_volume_impl(app_name: str, percent: int) -> Dict[str, Any]:
    target_proc = _resolve_target_process(app_name)
    sessions = _match_sessions(target_proc)
    if not sessions:
        return {"ok": False, "error": f"No active audio session for {target_proc or app_name}"}
    nxt = max(0.0, min(1.0, percent / 100.0))
    for s in sessions:
        s.SimpleAudioVolume.SetMasterVolume(nxt, None)
    return {"ok": True, "process": target_proc, "volume": int(round(nxt * 100))}


def set_app_volume(app_name: str, percent: int) -> Dict[str, Any]:
    return _run_com(_set_app_volume_impl, app_name, percent)


def _set_app_mute_impl(app_name: str, mode: str = "toggle") -> Dict[str, Any]:
    target_proc = _resolve_target_process(app_name)
    sessions = _match_sessions(target_proc)
    if not sessions:
        return {"ok": False, "error": f"No active audio session for {target_proc or app_name}"}
    cur = bool(sessions[0].SimpleAudioVolume.GetMute())
    if mode == "mute":
        new_val = True
    elif mode == "unmute":
        new_val = False
    else:
        new_val = not cur
    for s in sessions:
        s.SimpleAudioVolume.SetMute(1 if new_val else 0, None)
    return {"ok": True, "process": target_proc, "muted": new_val}


def set_app_mute(app_name: str, mode: str = "toggle") -> Dict[str, Any]:
    return _run_com(_set_app_mute_impl, app_name, mode)
