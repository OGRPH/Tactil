"""
Windows DPAPI-backed local Secrets Vault for Tactil.
Encrypts secrets (OBS passwords, webhook bearer tokens, API keys) using native
Windows CryptProtectData/CryptUnprotectData (per-user OS encryption) and stores
only the encrypted blob in `data/vault.dpapi`, keeping exported configs secret-free.
"""

from __future__ import annotations

import base64
import ctypes
import json
import logging
import re
import threading
from ctypes import wintypes
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend.config_store import DATA_DIR

logger = logging.getLogger("tactil.vault")

VAULT_PATH = DATA_DIR / "vault.dpapi"
SECRET_REF_RE = re.compile(r"\{\{\s*secret:([a-zA-Z0-9_.\-]{1,64})\s*\}\}")
VALID_KEY_RE = re.compile(r"^[a-zA-Z0-9_.\-]{1,64}$")

CRYPTPROTECT_UI_FORBIDDEN = 0x01


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


_crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
_kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

_crypt32.CryptProtectData.argtypes = (
    ctypes.POINTER(_DATA_BLOB),
    wintypes.LPCWSTR,
    ctypes.POINTER(_DATA_BLOB),
    ctypes.c_void_p,
    ctypes.c_void_p,
    wintypes.DWORD,
    ctypes.POINTER(_DATA_BLOB),
)
_crypt32.CryptProtectData.restype = wintypes.BOOL

_crypt32.CryptUnprotectData.argtypes = (
    ctypes.POINTER(_DATA_BLOB),
    ctypes.POINTER(wintypes.LPWSTR),
    ctypes.POINTER(_DATA_BLOB),
    ctypes.c_void_p,
    ctypes.c_void_p,
    wintypes.DWORD,
    ctypes.POINTER(_DATA_BLOB),
)
_crypt32.CryptUnprotectData.restype = wintypes.BOOL

_kernel32.LocalFree.argtypes = (wintypes.HLOCAL,)
_kernel32.LocalFree.restype = wintypes.HLOCAL


def _dpapi_encrypt(plaintext: bytes) -> bytes:
    if not plaintext:
        return b""
    buf = ctypes.create_string_buffer(plaintext, len(plaintext))
    in_blob = _DATA_BLOB(len(plaintext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out_blob = _DATA_BLOB()
    ok = _crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        "TactilVault",
        None,
        None,
        None,
        CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(f"DPAPI CryptProtectData failed (err={ctypes.get_last_error()})")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        _kernel32.LocalFree(out_blob.pbData)


def _dpapi_decrypt(ciphertext: bytes) -> bytes:
    if not ciphertext:
        return b""
    buf = ctypes.create_string_buffer(ciphertext, len(ciphertext))
    in_blob = _DATA_BLOB(len(ciphertext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out_blob = _DATA_BLOB()
    ok = _crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        None,
        None,
        None,
        CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(f"DPAPI CryptUnprotectData failed (err={ctypes.get_last_error()})")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        _kernel32.LocalFree(out_blob.pbData)


class SecretsVault:
    """Thread-safe DPAPI-encrypted key-value store for sensitive tokens & passwords."""

    def __init__(self, path: Path = VAULT_PATH) -> None:
        self._path = path
        self._lock = threading.RLock()
        self._secrets: Dict[str, str] = {}
        self._load()

    def _load(self) -> None:
        with self._lock:
            if not self._path.exists():
                self._secrets = {}
                return
            try:
                raw_b64 = self._path.read_text(encoding="ascii").strip()
                if not raw_b64:
                    self._secrets = {}
                    return
                decrypted = _dpapi_decrypt(base64.b64decode(raw_b64))
                parsed = json.loads(decrypted.decode("utf-8"))
                if isinstance(parsed, dict):
                    self._secrets = {str(k): str(v) for k, v in parsed.items() if VALID_KEY_RE.match(str(k))}
            except Exception as exc:
                logger.warning("Could not decrypt vault.dpapi: %s", exc)
                self._secrets = {}

    def _save(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(self._secrets, sort_keys=True, ensure_ascii=False).encode("utf-8")
        encrypted = _dpapi_encrypt(payload)
        encoded = base64.b64encode(encrypted).decode("ascii")
        tmp = self._path.with_suffix(".tmp")
        tmp.write_text(encoded, encoding="ascii")
        tmp.replace(self._path)

    def list_keys(self) -> List[str]:
        with self._lock:
            return sorted(self._secrets.keys())

    def has_secret(self, name: str) -> bool:
        with self._lock:
            return name in self._secrets and bool(self._secrets[name])

    def get_secret(self, name: str) -> Optional[str]:
        with self._lock:
            return self._secrets.get(name)

    def set_secret(self, name: str, value: str) -> None:
        key = name.strip()
        if not VALID_KEY_RE.match(key):
            raise ValueError("Secret name must be 1–64 alphanumeric, '_', '-', or '.' characters")
        with self._lock:
            self._secrets[key] = str(value)
            self._save()

    def delete_secret(self, name: str) -> bool:
        with self._lock:
            existed = name in self._secrets
            self._secrets.pop(name, None)
            if existed:
                self._save()
            return existed

    def resolve_string(self, text: str) -> str:
        """Replace `{{secret:name}}` placeholders just-in-time in memory."""
        if not text or "{{secret:" not in text and "{{" not in text:
            return text

        def _repl(match: re.Match[str]) -> str:
            key = match.group(1)
            val = self.get_secret(key)
            return val if val is not None else match.group(0)

        return SECRET_REF_RE.sub(_repl, text)

    def resolve_value(self, obj: Any) -> Any:
        """Recursively resolve `{{secret:...}}` references in strings, dicts, and lists."""
        if isinstance(obj, str):
            return self.resolve_string(obj)
        if isinstance(obj, dict):
            return {k: self.resolve_value(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [self.resolve_value(v) for v in obj]
        return obj


vault = SecretsVault()
