"""
Windows window management, foreground process inspection, application launch/focus,
and system actions (Lock PC).
"""

from __future__ import annotations

import ctypes
import os
import shlex
import subprocess
from ctypes import wintypes
from typing import Any, Dict, List, Optional

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SW_RESTORE = 9
SW_SHOW = 5

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.GetWindowTextLengthW.argtypes = (wintypes.HWND,)
user32.GetWindowTextLengthW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
user32.GetWindowTextW.restype = ctypes.c_int
user32.IsWindowVisible.argtypes = (wintypes.HWND,)
user32.IsWindowVisible.restype = wintypes.BOOL
user32.IsIconic.argtypes = (wintypes.HWND,)
user32.IsIconic.restype = wintypes.BOOL
user32.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
user32.ShowWindow.restype = wintypes.BOOL
user32.SetForegroundWindow.argtypes = (wintypes.HWND,)
user32.SetForegroundWindow.restype = wintypes.BOOL
user32.BringWindowToTop.argtypes = (wintypes.HWND,)
user32.BringWindowToTop.restype = wintypes.BOOL
user32.AttachThreadInput.argtypes = (wintypes.DWORD, wintypes.DWORD, wintypes.BOOL)
user32.AttachThreadInput.restype = wintypes.BOOL
user32.EnumWindows.argtypes = (WNDENUMPROC, wintypes.LPARAM)
user32.EnumWindows.restype = wintypes.BOOL
user32.LockWorkStation.restype = wintypes.BOOL

kernel32.GetCurrentThreadId.restype = wintypes.DWORD
kernel32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.CloseHandle.argtypes = (wintypes.HANDLE,)
kernel32.CloseHandle.restype = wintypes.BOOL
kernel32.QueryFullProcessImageNameW.argtypes = (
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),
)
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL


def _get_process_path(pid: int) -> str:
    if not pid:
        return ""
    handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return ""
    try:
        buf_size = wintypes.DWORD(1024)
        buf = ctypes.create_unicode_buffer(1024)
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(buf_size)):
            return buf.value
        return ""
    finally:
        kernel32.CloseHandle(handle)


def _get_window_title(hwnd: int) -> str:
    length = user32.GetWindowTextLengthW(hwnd)
    if length <= 0:
        return ""
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value


def get_foreground_app() -> Dict[str, Any]:
    """Return process name, full path, pid, and title of the active Windows foreground window."""
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return {"process": "", "path": "", "title": "", "pid": 0}
    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    path = _get_process_path(pid.value)
    process_name = os.path.basename(path) if path else ""
    title = _get_window_title(hwnd)
    return {
        "process": process_name,
        "path": path,
        "title": title,
        "pid": int(pid.value),
    }


def list_open_windows() -> List[Dict[str, Any]]:
    """List visible top-level windows with titles and process names (for editor autocomplete)."""
    results: List[Dict[str, Any]] = []

    def _callback(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        title = _get_window_title(hwnd)
        if not title:
            return True
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        path = _get_process_path(pid.value)
        proc = os.path.basename(path) if path else ""
        results.append({"hwnd": int(hwnd), "title": title, "process": proc, "path": path})
        return True

    user32.EnumWindows(WNDENUMPROC(_callback), 0)
    return results


def _bring_hwnd_to_front(hwnd: int) -> bool:
    """Reliably restore and focus a window on Windows even from a background process."""
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    else:
        user32.ShowWindow(hwnd, SW_SHOW)

    fg_hwnd = user32.GetForegroundWindow()
    fg_thread = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
    cur_thread = kernel32.GetCurrentThreadId()
    target_thread = user32.GetWindowThreadProcessId(hwnd, None)

    attached_fg = False
    attached_target = False
    try:
        if fg_thread and fg_thread != cur_thread:
            attached_fg = bool(user32.AttachThreadInput(cur_thread, fg_thread, True))
        if target_thread and target_thread != cur_thread:
            attached_target = bool(user32.AttachThreadInput(cur_thread, target_thread, True))
        user32.BringWindowToTop(hwnd)
        return bool(user32.SetForegroundWindow(hwnd))
    finally:
        if attached_target:
            user32.AttachThreadInput(cur_thread, target_thread, False)
        if attached_fg:
            user32.AttachThreadInput(cur_thread, fg_thread, False)


def focus_window(process_name: str = "", title_contains: str = "") -> bool:
    """Find a visible window matching process_name and/or title substring and bring it to foreground."""
    proc_q = process_name.strip().lower()
    title_q = title_contains.strip().lower()
    if not proc_q and not title_q:
        return False

    for win in list_open_windows():
        proc_match = not proc_q or win["process"].lower() == proc_q or proc_q in win["process"].lower()
        title_match = not title_q or title_q in win["title"].lower()
        if proc_match and title_match:
            return _bring_hwnd_to_front(win["hwnd"])
    return False


def launch_or_focus(
    target: str,
    args: str = "",
    working_dir: str = "",
    focus_if_running: bool = True,
    process_match: str = "",
    title_match: str = "",
) -> Dict[str, Any]:
    """
    Launch an executable, file, folder, or URL.
    If `focus_if_running` is True and a matching window is already open, bring it to focus instead.
    """
    target = os.path.expandvars(target.strip())
    if not target:
        if focus_if_running and (process_match or title_match):
            focused = focus_window(process_match, title_match)
            return {"ok": focused, "action": "focus", "focused": focused}
        return {"ok": False, "error": "No target path, URL, or window match specified"}

    # Check if already running and should focus
    if focus_if_running:
        proc_hint = process_match.strip()
        if not proc_hint and target.lower().endswith(".exe"):
            proc_hint = os.path.basename(target)
        if proc_hint or title_match.strip():
            if focus_window(proc_hint, title_match):
                return {"ok": True, "action": "focused"}

    # URLs, folders, or non-exe files -> os.startfile
    lower = target.lower()
    if lower.startswith(("http://", "https://", "mailto:", "ms-settings:", "steam://", "discord://")) or (
        not lower.endswith((".exe", ".bat", ".cmd")) and not args.strip()
    ):
        os.startfile(target)  # type: ignore[attr-defined]
        return {"ok": True, "action": "opened"}

    cmd = [target]
    if args.strip():
        cmd.extend(shlex.split(args, posix=False))
    cwd = os.path.expandvars(working_dir.strip()) or (os.path.dirname(target) if os.path.isfile(target) else None)
    subprocess.Popen(
        cmd,
        cwd=cwd or None,
        creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
        close_fds=True,
    )
    return {"ok": True, "action": "launched"}


def lock_workstation() -> Dict[str, Any]:
    """Lock the Windows PC immediately."""
    ok = bool(user32.LockWorkStation())
    return {"ok": ok}


# ---------- Window Manager & Multi-Monitor Power Tools ----------

HWND_TOPMOST = -1
HWND_NOTOPMOST = -2
GWL_EXSTYLE = -20
WS_EX_TOPMOST = 0x00000008
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_NOZORDER = 0x0004
SW_MAXIMIZE = 3
SW_MINIMIZE = 6
MONITOR_DEFAULTTONEAREST = 2

HWND_BROADCAST = 0xFFFF
WM_SYSCOMMAND = 0x0112
SC_MONITORPOWER = 0xF170
WM_SETTINGCHANGE = 0x001A
SMTO_ABORTIFHUNG = 0x0002


class MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", wintypes.RECT),
        ("rcWork", wintypes.RECT),
        ("dwFlags", wintypes.DWORD),
    ]


MONITORENUMPROC = ctypes.WINFUNCTYPE(
    wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM
)


def _get_monitors() -> List[Dict[str, Any]]:
    monitors: List[Dict[str, Any]] = []

    def _cb(hmon, _hdc, _lprect, _lparam) -> bool:
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            r = mi.rcWork
            monitors.append(
                {
                    "hmon": int(hmon),
                    "left": r.left,
                    "top": r.top,
                    "right": r.right,
                    "bottom": r.bottom,
                    "width": r.right - r.left,
                    "height": r.bottom - r.top,
                }
            )
        return True

    user32.EnumDisplayMonitors(None, None, MONITORENUMPROC(_cb), 0)
    monitors.sort(key=lambda m: (m["left"], m["top"]))
    return monitors


def window_manage(mode: str) -> Dict[str, Any]:
    """Manipulate the active foreground window (snap, maximize, minimize, next monitor, always-on-top)."""
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return {"ok": False, "error": "No active foreground window"}

    m = mode.strip().lower()
    if m == "maximize":
        if user32.IsZoomed(hwnd):
            user32.ShowWindow(hwnd, SW_RESTORE)
        else:
            user32.ShowWindow(hwnd, SW_MAXIMIZE)
        return {"ok": True, "mode": m}

    if m == "minimize":
        user32.ShowWindow(hwnd, SW_MINIMIZE)
        return {"ok": True, "mode": m}

    if m == "toggle_topmost":
        ex_style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        is_top = bool(ex_style & WS_EX_TOPMOST)
        target = HWND_NOTOPMOST if is_top else HWND_TOPMOST
        user32.SetWindowPos(hwnd, target, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE)
        return {"ok": True, "mode": m, "topmost": not is_top}

    if m in ("snap_left", "snap_right"):
        hmon = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if not user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            return {"ok": False, "error": "Could not read monitor geometry"}
        w = mi.rcWork
        half_w = (w.right - w.left) // 2
        height = w.bottom - w.top
        x = w.left if m == "snap_left" else w.left + half_w
        user32.ShowWindow(hwnd, SW_RESTORE)
        user32.SetWindowPos(hwnd, 0, x, w.top, half_w, height, SWP_NOZORDER)
        return {"ok": True, "mode": m}

    if m == "next_monitor":
        monitors = _get_monitors()
        if len(monitors) < 2:
            return {"ok": False, "error": "Only one monitor detected"}
        cur_hmon = int(user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST))
        idx = next((i for i, mon in enumerate(monitors) if mon["hmon"] == cur_hmon), 0)
        cur_mon = monitors[idx]
        nxt_mon = monitors[(idx + 1) % len(monitors)]

        was_max = bool(user32.IsZoomed(hwnd))
        rect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        win_w = min(rect.right - rect.left, nxt_mon["width"])
        win_h = min(rect.bottom - rect.top, nxt_mon["height"])
        rel_x = max(0, rect.left - cur_mon["left"])
        rel_y = max(0, rect.top - cur_mon["top"])
        new_x = nxt_mon["left"] + min(rel_x, max(0, nxt_mon["width"] - win_w))
        new_y = nxt_mon["top"] + min(rel_y, max(0, nxt_mon["height"] - win_h))

        user32.ShowWindow(hwnd, SW_RESTORE)
        user32.SetWindowPos(hwnd, 0, new_x, new_y, win_w, win_h, SWP_NOZORDER)
        if was_max:
            user32.ShowWindow(hwnd, SW_MAXIMIZE)
        return {"ok": True, "mode": m}

    if m == "minimize_others":
        for win in list_open_windows():
            if win["hwnd"] != int(hwnd):
                user32.ShowWindow(win["hwnd"], SW_MINIMIZE)
        return {"ok": True, "mode": m}

    return {"ok": False, "error": f"Unknown window mode: {mode}"}


def display_power_action(mode: str) -> Dict[str, Any]:
    """Turn off monitors, toggle Windows Dark/Light mode, or switch multi-monitor projection."""
    m = mode.strip().lower()
    if m == "monitors_off":
        user32.PostMessageW(HWND_BROADCAST, WM_SYSCOMMAND, SC_MONITORPOWER, 2)
        return {"ok": True, "mode": m}

    if m == "toggle_dark_mode":
        import winreg

        key_path = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as k:
            try:
                cur_val, _ = winreg.QueryValueEx(k, "AppsUseLightTheme")
            except FileNotFoundError:
                cur_val = 0
            new_val = 0 if cur_val else 1
            winreg.SetValueEx(k, "AppsUseLightTheme", 0, winreg.REG_DWORD, new_val)
            winreg.SetValueEx(k, "SystemUsesLightTheme", 0, winreg.REG_DWORD, new_val)
        result = ctypes.c_ulong(0)
        user32.SendMessageTimeoutW(
            HWND_BROADCAST, WM_SETTINGCHANGE, 0, "ImmersiveColorSet", SMTO_ABORTIFHUNG, 1000, ctypes.byref(result)
        )
        return {"ok": True, "mode": m, "dark_mode": new_val == 0}

    switch_map = {
        "display_internal": "/internal",
        "display_external": "/external",
        "display_extend": "/extend",
        "display_clone": "/clone",
    }
    if m in switch_map:
        subprocess.Popen(["DisplaySwitch.exe", switch_map[m]])
        return {"ok": True, "mode": m}

    return {"ok": False, "error": f"Unknown display mode: {mode}"}
