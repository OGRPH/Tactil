"""
Secure GitHub update checker and updater for GlassDeck.
Checks the official neekzki/GlassDeck repository over TLS 1.2+ and pulls updates
via `git pull --ff-only` (if cloned with Git) or safe ZIP archive extraction
(preserving `data/`, `.venv/`, and user configurations).
"""

from __future__ import annotations

import io
import logging
import shutil
import ssl
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import httpx

from backend.config_store import BASE_DIR, IS_FROZEN

logger = logging.getLogger("glassdeck.updater")

APP_VERSION = "1.1.1"
GITHUB_OWNER = "neekzki"
GITHUB_REPO = "GlassDeck"
GITHUB_BRANCH = "main"
GITHUB_REPO_URL = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}"
GITHUB_API_RELEASE = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/latest"
GITHUB_API_COMMIT = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/commits/{GITHUB_BRANCH}"
GITHUB_ARCHIVE_ZIP = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}/archive/refs/heads/{GITHUB_BRANCH}.zip"

MAX_ARCHIVE_BYTES = 50 * 1024 * 1024  # 50 MB safety cap
ALLOWED_ZIP_TOP_LEVEL = {
    "backend",
    "frontend",
    "scripts",
    "desktop",
    "run.py",
    "requirements.txt",
    "install.bat",
    "start.bat",
    "start_tray.vbs",
    "README.md",
    "LICENSE",
    ".gitignore",
}


def _tls_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    return ctx


def _parse_semver(ver: str) -> Tuple[int, ...]:
    cleaned = (ver or "").strip().lstrip("vV")
    parts = []
    for token in cleaned.split("."):
        num = "".join(ch for ch in token if ch.isdigit())
        parts.append(int(num) if num else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def _run_git(args: list[str], timeout: int = 20) -> Tuple[int, str, str]:
    git_bin = shutil.which("git")
    if not git_bin:
        return (127, "", "git not installed")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    res = subprocess.run(
        [git_bin, *args],
        cwd=str(BASE_DIR),
        capture_output=True,
        text=True,
        timeout=timeout,
        creationflags=flags,
    )
    return (res.returncode, res.stdout.strip(), res.stderr.strip())


def get_local_commit() -> str:
    if not (BASE_DIR / ".git").exists():
        return ""
    rc, out, _ = _run_git(["rev-parse", "--short", "HEAD"], timeout=5)
    return out if rc == 0 else ""


def _can_git_pull() -> bool:
    return (BASE_DIR / ".git").exists() and shutil.which("git") is not None


async def check_for_updates() -> Dict[str, Any]:
    """Query GitHub Releases and main branch HEAD to see if a newer version is available."""
    local_commit = get_local_commit()
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": f"GlassDeck/{APP_VERSION}",
    }

    latest_version = APP_VERSION
    release_url = f"{GITHUB_REPO_URL}/releases"
    release_notes = ""
    exe_asset_url = ""
    remote_commit = ""
    remote_commit_msg = ""

    async with httpx.AsyncClient(
        timeout=10.0,
        verify=_tls_context(),
        follow_redirects=True,
        headers=headers,
    ) as client:
        # 1. Check latest GitHub Release (if any exists)
        try:
            rel_resp = await client.get(GITHUB_API_RELEASE)
            if rel_resp.status_code == 200:
                rel = rel_resp.json()
                tag = str(rel.get("tag_name") or "").strip()
                if tag:
                    latest_version = tag.lstrip("vV")
                release_url = str(rel.get("html_url") or release_url)
                release_notes = str(rel.get("body") or "")[:1500]
                for asset in rel.get("assets") or []:
                    if str(asset.get("name") or "").lower() == "glassdeck.exe":
                        exe_asset_url = str(asset.get("browser_download_url") or "")
                        break
        except Exception as exc:
            logger.debug("GitHub release check skipped: %s", exc)

        # 2. Check latest commit on main branch
        try:
            com_resp = await client.get(GITHUB_API_COMMIT)
            if com_resp.status_code == 200:
                cdata = com_resp.json()
                sha = str(cdata.get("sha") or "")
                remote_commit = sha[:7] if sha else ""
                remote_commit_msg = str((cdata.get("commit") or {}).get("message") or "").splitlines()[0][:120]
        except Exception as exc:
            logger.warning("GitHub commit check failed: %s", exc)
            return {
                "ok": False,
                "error": "Could not reach GitHub. Check your internet connection.",
                "current_version": APP_VERSION,
                "local_commit": local_commit,
                "repo_url": GITHUB_REPO_URL,
            }

    version_newer = _parse_semver(latest_version) > _parse_semver(APP_VERSION)
    commit_newer = bool(local_commit and remote_commit and not remote_commit.startswith(local_commit) and not local_commit.startswith(remote_commit))
    update_available = version_newer or commit_newer

    return {
        "ok": True,
        "current_version": APP_VERSION,
        "latest_version": latest_version,
        "local_commit": local_commit,
        "remote_commit": remote_commit,
        "remote_commit_msg": remote_commit_msg,
        "update_available": update_available,
        "release_url": release_url,
        "release_notes": release_notes,
        "exe_asset_url": exe_asset_url,
        "repo_url": GITHUB_REPO_URL,
        "can_git_pull": _can_git_pull(),
    }


def _install_requirements_if_needed() -> None:
    req_file = BASE_DIR / "requirements.txt"
    if not req_file.exists():
        return
    pip_exe = BASE_DIR / ".venv" / "Scripts" / "pip.exe"
    cmd = [str(pip_exe), "install", "-r", str(req_file), "--quiet"] if pip_exe.exists() else [sys.executable, "-m", "pip", "install", "-r", str(req_file), "--quiet"]
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        subprocess.run(cmd, cwd=str(BASE_DIR), capture_output=True, timeout=120, creationflags=flags)
    except Exception as exc:
        logger.warning("pip install after update failed: %s", exc)


def _apply_via_git_pull() -> Dict[str, Any]:
    req_before = (BASE_DIR / "requirements.txt").read_bytes() if (BASE_DIR / "requirements.txt").exists() else b""

    rc, _, err = _run_git(["fetch", "origin", GITHUB_BRANCH], timeout=30)
    if rc != 0:
        return {"ok": False, "error": f"git fetch failed: {err or 'network error'}"}

    rc, out, err = _run_git(["pull", "--ff-only", "origin", GITHUB_BRANCH], timeout=30)
    if rc != 0:
        return {
            "ok": False,
            "error": "Could not fast-forward pull (you may have local uncommitted changes). Commit or stash them, or pull manually.",
        }

    req_after = (BASE_DIR / "requirements.txt").read_bytes() if (BASE_DIR / "requirements.txt").exists() else b""
    deps_updated = False
    if req_after != req_before:
        _install_requirements_if_needed()
        deps_updated = True

    already = "already up to date" in (out or "").lower()
    return {
        "ok": True,
        "method": "git_pull",
        "updated": not already,
        "deps_updated": deps_updated,
        "local_commit": get_local_commit(),
        "message": (
            "Already up to date!"
            if already
            else "Pulled latest update from GitHub! Refresh the editor or restart the local agent from the tray icon."
        ),
    }


async def _apply_via_zip() -> Dict[str, Any]:
    req_before = (BASE_DIR / "requirements.txt").read_bytes() if (BASE_DIR / "requirements.txt").exists() else b""

    async with httpx.AsyncClient(
        timeout=30.0,
        verify=_tls_context(),
        follow_redirects=True,
        headers={"User-Agent": f"GlassDeck/{APP_VERSION}"},
    ) as client:
        chunks = []
        total = 0
        async with client.stream("GET", GITHUB_ARCHIVE_ZIP) as resp:
            if resp.status_code != 200:
                return {"ok": False, "error": f"GitHub archive download failed (HTTP {resp.status_code})"}
            async for chunk in resp.aiter_bytes(65536):
                total += len(chunk)
                if total > MAX_ARCHIVE_BYTES:
                    return {"ok": False, "error": "Downloaded archive exceeded 50 MB safety limit"}
                chunks.append(chunk)

    raw_zip = b"".join(chunks)
    base_resolved = BASE_DIR.resolve()
    files_written = 0

    with zipfile.ZipFile(io.BytesIO(raw_zip)) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            parts = Path(info.filename).parts
            if len(parts) < 2:
                continue
            rel_parts = parts[1:]  # strip GitHub's top-level GlassDeck-main/ prefix
            if rel_parts[0] not in ALLOWED_ZIP_TOP_LEVEL:
                continue
            dest = (BASE_DIR / Path(*rel_parts)).resolve()
            try:
                dest.relative_to(base_resolved)
            except ValueError:
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(info))
            files_written += 1

    req_after = (BASE_DIR / "requirements.txt").read_bytes() if (BASE_DIR / "requirements.txt").exists() else b""
    deps_updated = False
    if req_after != req_before:
        _install_requirements_if_needed()
        deps_updated = True

    return {
        "ok": True,
        "method": "zip",
        "updated": files_written > 0,
        "files_written": files_written,
        "deps_updated": deps_updated,
        "message": f"Updated {files_written} files from GitHub! Refresh the editor or restart the local agent from the tray icon.",
    }


async def apply_update() -> Dict[str, Any]:
    """Pull the latest version from GitHub via git pull (preferred) or safe ZIP extraction."""
    if IS_FROZEN:
        return {
            "ok": False,
            "error": "Standalone installer build detected. Click 'View Releases on GitHub' to download and run the latest GlassDeck setup .exe.",
        }
    if _can_git_pull():
        return _apply_via_git_pull()
    return await _apply_via_zip()
