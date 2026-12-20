"""
Windows native keystroke and text injection using Win32 SendInput with hardware scan codes.
Designed for maximum compatibility with Discord soundboard shortcuts, DirectInput/RawInput games,
and background desktop applications.
"""

from __future__ import annotations

import ctypes
import time
from ctypes import wintypes
from typing import Iterable, List, Optional

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

INPUT_MOUSE = 0
INPUT_KEYBOARD = 1
INPUT_HARDWARE = 2

KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
KEYEVENTF_SCANCODE = 0x0008

MAPVK_VK_TO_VSC = 0

CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002

# Ensure 64-bit pointer-sized ULONG_PTR
ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", wintypes.LONG),
        ("dy", wintypes.LONG),
        ("mouseData", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", wintypes.DWORD),
        ("wParamL", wintypes.WORD),
        ("wParamH", wintypes.WORD),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [
        ("mi", MOUSEINPUT),
        ("ki", KEYBDINPUT),
        ("hi", HARDWAREINPUT),
    ]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [
        ("type", wintypes.DWORD),
        ("u", _INPUT_UNION),
    ]


user32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int)
user32.SendInput.restype = wintypes.UINT
user32.MapVirtualKeyW.argtypes = (wintypes.UINT, wintypes.UINT)
user32.MapVirtualKeyW.restype = wintypes.UINT

kernel32.GlobalAlloc.argtypes = (wintypes.UINT, ctypes.c_size_t)
kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
kernel32.GlobalLock.argtypes = (wintypes.HGLOBAL,)
kernel32.GlobalLock.restype = wintypes.LPVOID
kernel32.GlobalUnlock.argtypes = (wintypes.HGLOBAL,)
kernel32.GlobalUnlock.restype = wintypes.BOOL
kernel32.GlobalFree.argtypes = (wintypes.HGLOBAL,)
kernel32.GlobalFree.restype = wintypes.HGLOBAL

# Canonical key name -> Windows Virtual Key code
VK_MAP: dict[str, int] = {
    # Modifiers
    "ctrl": 0xA2,        # VK_LCONTROL
    "control": 0xA2,
    "lctrl": 0xA2,
    "rctrl": 0xA3,       # VK_RCONTROL
    "shift": 0xA0,       # VK_LSHIFT
    "lshift": 0xA0,
    "rshift": 0xA1,      # VK_RSHIFT
    "alt": 0xA4,         # VK_LMENU
    "lalt": 0xA4,
    "ralt": 0xA5,        # VK_RMENU
    "altgr": 0xA5,
    "win": 0x5B,         # VK_LWIN
    "lwin": 0x5B,
    "meta": 0x5B,
    "super": 0x5B,
    "rwin": 0x5C,        # VK_RWIN
    # Common control keys
    "backspace": 0x08,
    "tab": 0x09,
    "enter": 0x0D,
    "return": 0x0D,
    "pause": 0x13,
    "capslock": 0x14,
    "esc": 0x1B,
    "escape": 0x1B,
    "space": 0x20,
    " ": 0x20,
    "pageup": 0x21,
    "pgup": 0x21,
    "pagedown": 0x22,
    "pgdn": 0x22,
    "end": 0x23,
    "home": 0x24,
    "left": 0x25,
    "arrowleft": 0x25,
    "up": 0x26,
    "arrowup": 0x26,
    "right": 0x27,
    "arrowright": 0x27,
    "down": 0x28,
    "arrowdown": 0x28,
    "printscreen": 0x2C,
    "prtsc": 0x2C,
    "insert": 0x2D,
    "ins": 0x2D,
    "delete": 0x2E,
    "del": 0x2E,
    "apps": 0x5D,
    "contextmenu": 0x5D,
    "numlock": 0x90,
    "scrolllock": 0x91,
    # Numpad
    "num0": 0x60,
    "numpad0": 0x60,
    "num1": 0x61,
    "numpad1": 0x61,
    "num2": 0x62,
    "numpad2": 0x62,
    "num3": 0x63,
    "numpad3": 0x63,
    "num4": 0x64,
    "numpad4": 0x64,
    "num5": 0x65,
    "numpad5": 0x65,
    "num6": 0x66,
    "numpad6": 0x66,
    "num7": 0x67,
    "numpad7": 0x67,
    "num8": 0x68,
    "numpad8": 0x68,
    "num9": 0x69,
    "numpad9": 0x69,
    "nummul": 0x6A,
    "numpadmultiply": 0x6A,
    "numadd": 0x6B,
    "numpadadd": 0x6B,
    "numsub": 0x6D,
    "numpadsubtract": 0x6D,
    "numdec": 0x6E,
    "numpaddecimal": 0x6E,
    "numdiv": 0x6F,
    "numpaddivide": 0x6F,
    "numenter": 0x0D,
    "numpadenter": 0x0D,
    # OEM punctuation (US layout)
    ";": 0xBA,
    "semicolon": 0xBA,
    "=": 0xBB,
    "equal": 0xBB,
    "plus": 0xBB,
    ",": 0xBC,
    "comma": 0xBC,
    "-": 0xBD,
    "minus": 0xBD,
    ".": 0xBE,
    "period": 0xBE,
    "/": 0xBF,
    "slash": 0xBF,
    "`": 0xC0,
    "backquote": 0xC0,
    "tilde": 0xC0,
    "[": 0xDB,
    "bracketleft": 0xDB,
    "\\": 0xDC,
    "backslash": 0xDC,
    "]": 0xDD,
    "bracketright": 0xDD,
    "'": 0xDE,
    "quote": 0xDE,
    # Media & Browser keys
    "volumemute": 0xAD,
    "volumedown": 0xAE,
    "volumeup": 0xAF,
    "medianext": 0xB0,
    "mediatracknext": 0xB0,
    "mediaprev": 0xB1,
    "mediatrackprevious": 0xB1,
    "mediastop": 0xB2,
    "mediaplaypause": 0xB3,
    "browserback": 0xA6,
    "browserforward": 0xA7,
    "browserrefresh": 0xA8,
}

# Add A-Z and 0-9
for _c in "abcdefghijklmnopqrstuvwxyz":
    VK_MAP[_c] = ord(_c.upper())
for _d in "0123456789":
    VK_MAP[_d] = ord(_d)

# Add F1-F24 (0x70 - 0x87)
for _i in range(1, 25):
    VK_MAP[f"f{_i}"] = 0x6F + _i

# Keys that require KEYEVENTF_EXTENDEDKEY flag
EXTENDED_VKS = {
    0xA3,  # VK_RCONTROL
    0xA5,  # VK_RMENU
    0x5B,  # VK_LWIN
    0x5C,  # VK_RWIN
    0x5D,  # VK_APPS
    0x21,  # VK_PRIOR (PageUp)
    0x22,  # VK_NEXT (PageDown)
    0x23,  # VK_END
    0x24,  # VK_HOME
    0x25,  # VK_LEFT
    0x26,  # VK_UP
    0x27,  # VK_RIGHT
    0x28,  # VK_DOWN
    0x2C,  # VK_SNAPSHOT
    0x2D,  # VK_INSERT
    0x2E,  # VK_DELETE
    0x6F,  # VK_DIVIDE
    0x90,  # VK_NUMLOCK
}

# Media/virtual keys that work best via VK (no hardware scan code)
VK_ONLY_KEYS = {
    0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3,
    0xA6, 0xA7, 0xA8,
}

# Modifier ordering so modifiers always press first and release last
MODIFIER_VKS = {0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C}


def resolve_vk(key_name: str) -> tuple[int, bool]:
    """Resolve a human-readable key name into (vk_code, force_extended)."""
    cleaned = key_name.strip().lower()
    if cleaned in ("numenter", "numpadenter"):
        return 0x0D, True
    if cleaned in VK_MAP:
        vk = VK_MAP[cleaned]
        return vk, vk in EXTENDED_VKS
    # Support raw hex VK codes like "0x7C"
    if cleaned.startswith("0x"):
        vk = int(cleaned, 16)
        return vk, vk in EXTENDED_VKS
    raise ValueError(f"Unknown key name: {key_name!r}")


def _make_key_input(vk: int, key_up: bool = False, force_extended: bool = False) -> INPUT:
    """Build a Win32 INPUT structure using hardware scan code + VK."""
    flags = KEYEVENTF_KEYUP if key_up else 0
    if force_extended or vk in EXTENDED_VKS:
        flags |= KEYEVENTF_EXTENDEDKEY

    if vk in VK_ONLY_KEYS:
        scan = 0
    else:
        scan = user32.MapVirtualKeyW(vk, MAPVK_VK_TO_VSC) & 0xFF
        if scan != 0:
            flags |= KEYEVENTF_SCANCODE

    # Provide BOTH wVk and wScan: RawInput/games inspect wScan + SCANCODE,
    # while global hotkey hooks (Discord, Electron, RegisterHotKey) inspect wVk.
    ki = KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags, time=0, dwExtraInfo=0)
    return INPUT(type=INPUT_KEYBOARD, ki=ki)


def _send_inputs(inputs: List[INPUT]) -> int:
    if not inputs:
        return 0
    arr = (INPUT * len(inputs))(*inputs)
    return int(user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT)))


def send_hotkey(keys: Iterable[str], hold_ms: int = 45) -> None:
    """
    Press and release a key combination using hardware scan codes.
    Modifiers are pressed first, held for `hold_ms`, then released in reverse order.
    """
    resolved: List[tuple[int, bool]] = [resolve_vk(k) for k in keys if k and k.strip()]
    if not resolved:
        return

    # Deduplicate while preserving order, placing modifiers first
    seen = set()
    modifiers: List[tuple[int, bool]] = []
    regular: List[tuple[int, bool]] = []
    for vk, ext in resolved:
        if (vk, ext) in seen:
            continue
        seen.add((vk, ext))
        if vk in MODIFIER_VKS:
            modifiers.append((vk, ext))
        else:
            regular.append((vk, ext))

    ordered = modifiers + regular
    hold_s = max(0.01, min(hold_ms, 5000) / 1000.0)

    # Press modifiers first, tiny settle gap if modifiers + regular keys, then press regular keys
    if modifiers and regular:
        _send_inputs([_make_key_input(vk, key_up=False, force_extended=ext) for vk, ext in modifiers])
        time.sleep(0.012)
        _send_inputs([_make_key_input(vk, key_up=False, force_extended=ext) for vk, ext in regular])
    else:
        _send_inputs([_make_key_input(vk, key_up=False, force_extended=ext) for vk, ext in ordered])

    time.sleep(hold_s)

    # Release regular keys first, then modifiers
    if modifiers and regular:
        _send_inputs([_make_key_input(vk, key_up=True, force_extended=ext) for vk, ext in reversed(regular)])
        time.sleep(0.012)
        _send_inputs([_make_key_input(vk, key_up=True, force_extended=ext) for vk, ext in reversed(modifiers)])
    else:
        _send_inputs([_make_key_input(vk, key_up=True, force_extended=ext) for vk, ext in reversed(ordered)])


def send_media_key(key_name: str) -> None:
    """Send a single media key tap."""
    send_hotkey([key_name], hold_ms=30)


def type_unicode_text(text: str, interval_ms: int = 2) -> None:
    """Type arbitrary Unicode text via SendInput KEYEVENTF_UNICODE."""
    if not text:
        return
    interval_s = max(0.0, min(interval_ms, 100) / 1000.0)
    # Encode to UTF-16LE code units so surrogate pairs (emoji) work cleanly
    utf16 = text.encode("utf-16-le")
    units = [int.from_bytes(utf16[i : i + 2], "little") for i in range(0, len(utf16), 2)]
    for code_unit in units:
        if code_unit == 0x0A:  # newline -> Enter
            send_hotkey(["enter"], hold_ms=15)
            continue
        down = INPUT(
            type=INPUT_KEYBOARD,
            ki=KEYBDINPUT(wVk=0, wScan=code_unit, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0),
        )
        up = INPUT(
            type=INPUT_KEYBOARD,
            ki=KEYBDINPUT(
                wVk=0,
                wScan=code_unit,
                dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                time=0,
                dwExtraInfo=0,
            ),
        )
        _send_inputs([down, up])
        if interval_s > 0:
            time.sleep(interval_s)


def _get_clipboard_text() -> Optional[str]:
    if not user32.OpenClipboard(None):
        return None
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return None
        ptr = kernel32.GlobalLock(handle)
        if not ptr:
            return None
        try:
            return ctypes.wstring_at(ptr)
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def _set_clipboard_text(text: str) -> bool:
    if not user32.OpenClipboard(None):
        return False
    try:
        user32.EmptyClipboard()
        encoded = (text + "\0").encode("utf-16-le")
        hmem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
        if not hmem:
            return False
        ptr = kernel32.GlobalLock(hmem)
        if not ptr:
            kernel32.GlobalFree(hmem)
            return False
        ctypes.memmove(ptr, encoded, len(encoded))
        kernel32.GlobalUnlock(hmem)
        if not user32.SetClipboardData(CF_UNICODETEXT, hmem):
            kernel32.GlobalFree(hmem)
            return False
        return True
    finally:
        user32.CloseClipboard()


def paste_text(text: str, restore_clipboard: bool = True) -> None:
    """Paste text via Windows clipboard + Ctrl+V, optionally restoring previous clipboard text."""
    if not text:
        return
    previous = _get_clipboard_text() if restore_clipboard else None
    if _set_clipboard_text(text):
        time.sleep(0.025)
        send_hotkey(["ctrl", "v"], hold_ms=35)
        if restore_clipboard and previous is not None:
            time.sleep(0.12)
            _set_clipboard_text(previous)
    else:
        type_unicode_text(text)
