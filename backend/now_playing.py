"""
Windows System Media Transport Controls (SMTC) 'Now Playing' reader via WinRT.
Works automatically with Spotify, YouTube (Chrome/Edge), Apple Music, Tidal, VLC, etc.
"""

from __future__ import annotations

from typing import Any, Dict

_STATUS_MAP = {
    0: "closed",
    1: "opened",
    2: "changing",
    3: "stopped",
    4: "playing",
    5: "paused",
}


async def get_now_playing() -> Dict[str, Any]:
    """Return current Windows media track title, artist, app, and playback status."""
    empty = {
        "available": False,
        "title": "",
        "artist": "",
        "album": "",
        "app": "",
        "status": "stopped",
        "is_playing": False,
    }
    try:
        from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as Manager

        manager = await Manager.request_async()
        session = manager.get_current_session()
        if not session:
            return empty

        info = await session.try_get_media_properties_async()
        pb = session.get_playback_info()
        status_int = int(pb.playback_status) if pb else 3
        status = _STATUS_MAP.get(status_int, "stopped")

        return {
            "available": True,
            "title": (info.title or "").strip() if info else "",
            "artist": (info.artist or "").strip() if info else "",
            "album": (info.album_title or "").strip() if info else "",
            "app": (session.source_app_user_model_id or "").strip(),
            "status": status,
            "is_playing": status == "playing",
        }
    except Exception:
        return empty
