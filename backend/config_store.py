"""
JSON configuration persistence, default starter deck, and pairing credential storage.
"""

from __future__ import annotations

import copy
import json
import os
import secrets
import sys
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend import workspace_store

IS_FROZEN = bool(getattr(sys, "frozen", False))
if IS_FROZEN:
    # Read-only bundled assets live in PyInstaller's _MEIPASS (or next to exe);
    # writable user data lives in %LOCALAPPDATA%\Tactil\data so Program Files installs work cleanly.
    RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    BASE_DIR = Path(sys.executable).resolve().parent
    DATA_DIR = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Tactil" / "data"
else:
    BASE_DIR = Path(__file__).resolve().parent.parent
    RESOURCE_DIR = BASE_DIR
    DATA_DIR = BASE_DIR / "data"

UPLOADS_DIR = DATA_DIR / "uploads"
CONFIG_PATH = DATA_DIR / "config.json"
AUTH_PATH = DATA_DIR / "auth.json"


def _uid(prefix: str = "btn") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def build_default_config() -> Dict[str, Any]:
    """Create a polished starter configuration showcasing all Stream Deck features."""
    return {
        "version": 1,
        "settings": {
            "auto_switch_enabled": True,
            "show_status_bar": True,
            "haptic_visual": True,
            "button_gap_px": 12,
            "button_radius_px": 18,
            "default_profile_id": "prof_main",
            "obs": {
                "enabled": False,
                "host": "127.0.0.1",
                "port": 4455,
                "password": "",
            },
        },
        "profiles": [
            {
                "id": "prof_main",
                "name": "Main Deck",
                "cols": 5,
                "rows": 3,
                "auto_switch_apps": [],
                "pages": [
                    {
                        "id": "page_main_1",
                        "name": "Home",
                        "buttons": {
                            "0": {
                                "id": "btn_mic_mute",
                                "label": "Mic Live",
                                "active_label": "Mic Muted",
                                "icon": {"type": "svg", "value": "mic"},
                                "active_icon": {"type": "svg", "value": "mic-off"},
                                "color": "#14532d",
                                "active_color": "#991b1b",
                                "text_color": "#ffffff",
                                "type": "toggle",
                                "state_binding": "mic_mute",
                                "action": {"type": "mic", "mode": "toggle_mute"},
                            },
                            "1": {
                                "id": "btn_vol_mute",
                                "label": "Audio On",
                                "active_label": "Muted",
                                "icon": {"type": "svg", "value": "volume-2"},
                                "active_icon": {"type": "svg", "value": "volume-x"},
                                "color": "#1e3a5f",
                                "active_color": "#7f1d1d",
                                "text_color": "#ffffff",
                                "type": "toggle",
                                "state_binding": "master_mute",
                                "action": {"type": "volume", "mode": "toggle_mute"},
                            },
                            "2": {
                                "id": "btn_vol_down",
                                "label": "Vol -",
                                "icon": {"type": "svg", "value": "volume-1"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "volume", "mode": "down", "step": 6},
                            },
                            "3": {
                                "id": "btn_vol_up",
                                "label": "Vol +",
                                "icon": {"type": "svg", "value": "volume-2"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "volume", "mode": "up", "step": 6},
                            },
                            "4": {
                                "id": "btn_audio_switch",
                                "label": "Switch Audio",
                                "icon": {"type": "svg", "value": "headphones"},
                                "color": "#312e81",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "audio_device", "mode": "cycle", "devices": []},
                            },
                            "5": {
                                "id": "btn_prev",
                                "label": "Prev Track",
                                "icon": {"type": "svg", "value": "skip-back"},
                                "color": "#18181b",
                                "text_color": "#e4e4e7",
                                "type": "action",
                                "action": {"type": "media", "mode": "prev"},
                            },
                            "6": {
                                "id": "btn_play_pause",
                                "label": "Play / Pause",
                                "icon": {"type": "svg", "value": "play"},
                                "color": "#065f46",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "media", "mode": "play_pause"},
                            },
                            "7": {
                                "id": "btn_next",
                                "label": "Next Track",
                                "icon": {"type": "svg", "value": "skip-forward"},
                                "color": "#18181b",
                                "text_color": "#e4e4e7",
                                "type": "action",
                                "action": {"type": "media", "mode": "next"},
                            },
                            "8": {
                                "id": "btn_folder_soundboard",
                                "label": "Soundboard",
                                "icon": {"type": "svg", "value": "music"},
                                "color": "#4c1d95",
                                "text_color": "#ffffff",
                                "type": "folder",
                                "folder": {
                                    "name": "Discord Soundboard",
                                    "buttons": {
                                        "1": {
                                            "id": "btn_sb_1",
                                            "label": "Airhorn",
                                            "icon": {"type": "emoji", "value": "📢"},
                                            "color": "#7c2d12",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f13"], "hold_ms": 50},
                                        },
                                        "2": {
                                            "id": "btn_sb_2",
                                            "label": "Rimshot",
                                            "icon": {"type": "emoji", "value": "🥁"},
                                            "color": "#713f12",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f14"], "hold_ms": 50},
                                        },
                                        "3": {
                                            "id": "btn_sb_3",
                                            "label": "Applause",
                                            "icon": {"type": "emoji", "value": "👏"},
                                            "color": "#14532d",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f15"], "hold_ms": 50},
                                        },
                                        "4": {
                                            "id": "btn_sb_4",
                                            "label": "Bruh",
                                            "icon": {"type": "emoji", "value": "💀"},
                                            "color": "#3b0764",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f16"], "hold_ms": 50},
                                        },
                                        "5": {
                                            "id": "btn_sb_5",
                                            "label": "Sad Trombone",
                                            "icon": {"type": "emoji", "value": "🎺"},
                                            "color": "#1e3a8a",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f17"], "hold_ms": 50},
                                        },
                                        "6": {
                                            "id": "btn_sb_6",
                                            "label": "Crickets",
                                            "icon": {"type": "emoji", "value": "🦗"},
                                            "color": "#064e3b",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f18"], "hold_ms": 50},
                                        },
                                    },
                                },
                            },
                            "9": {
                                "id": "btn_discord_profile",
                                "label": "Discord Deck",
                                "icon": {"type": "svg", "value": "message-square"},
                                "color": "#3730a3",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "profile", "profile_id": "prof_discord"},
                            },
                            "10": {
                                "id": "btn_snip",
                                "label": "Screenshot",
                                "icon": {"type": "svg", "value": "camera"},
                                "color": "#0f766e",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["win", "shift", "s"], "hold_ms": 45},
                            },
                            "11": {
                                "id": "btn_terminal",
                                "label": "Terminal",
                                "icon": {"type": "svg", "value": "terminal"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {
                                    "type": "launch",
                                    "target": "wt.exe",
                                    "args": "",
                                    "focus_if_running": True,
                                    "process_match": "WindowsTerminal.exe",
                                },
                            },
                            "12": {
                                "id": "btn_macro_focus",
                                "label": "Focus Macro",
                                "icon": {"type": "svg", "value": "layers"},
                                "color": "#6d28d9",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {
                                    "type": "multi_action",
                                    "steps": [
                                        {"delay_ms": 0, "action": {"type": "mic", "mode": "mute"}},
                                        {"delay_ms": 150, "action": {"type": "volume", "mode": "set", "level": 35}},
                                    ],
                                },
                            },
                            "13": {
                                "id": "btn_snippet_gg",
                                "label": "Paste GG",
                                "icon": {"type": "svg", "value": "type"},
                                "color": "#0369a1",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {
                                    "type": "text",
                                    "text": "gg wp!",
                                    "mode": "paste",
                                    "press_enter": False,
                                    "restore_clipboard": True,
                                },
                            },
                            "14": {
                                "id": "btn_lock_pc",
                                "label": "Lock PC",
                                "icon": {"type": "svg", "value": "lock"},
                                "color": "#7f1d1d",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "system", "mode": "lock_pc"},
                            },
                        },
                    },
                    {
                        "id": "page_main_2",
                        "name": "Shortcuts",
                        "buttons": {
                            "0": {
                                "id": "btn_task_mgr",
                                "label": "Task Mgr",
                                "icon": {"type": "svg", "value": "cpu"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "shift", "esc"], "hold_ms": 45},
                            },
                            "1": {
                                "id": "btn_explorer",
                                "label": "Files",
                                "icon": {"type": "svg", "value": "folder"},
                                "color": "#0369a1",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["win", "e"], "hold_ms": 45},
                            },
                            "2": {
                                "id": "btn_custom_toggle",
                                "label": "Stream Off",
                                "active_label": "LIVE",
                                "icon": {"type": "svg", "value": "radio"},
                                "active_icon": {"type": "svg", "value": "radio"},
                                "color": "#27272a",
                                "active_color": "#dc2626",
                                "text_color": "#ffffff",
                                "type": "toggle",
                                "state_binding": "custom",
                                "action": {"type": "hotkey", "keys": ["ctrl", "alt", "f19"], "hold_ms": 50},
                                "off_action": {"type": "hotkey", "keys": ["ctrl", "alt", "f19"], "hold_ms": 50},
                            },
                            "3": {
                                "id": "btn_webhook_demo",
                                "label": "Desk Lamp",
                                "icon": {"type": "svg", "value": "sun"},
                                "color": "#854d0e",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {
                                    "type": "webhook",
                                    "url": "http://192.168.1.100:8123/api/webhook/desk_lamp",
                                    "method": "POST",
                                    "headers": {},
                                    "body": "{\"toggle\": true}",
                                },
                            },
                            "4": {
                                "id": "btn_gaming_profile",
                                "label": "Gaming Deck",
                                "icon": {"type": "svg", "value": "gamepad-2"},
                                "color": "#166534",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "profile", "profile_id": "prof_gaming"},
                            },
                        },
                    },
                ],
            },
            {
                "id": "prof_discord",
                "name": "Discord & Voice",
                "cols": 5,
                "rows": 3,
                "auto_switch_apps": ["Discord.exe"],
                "pages": [
                    {
                        "id": "page_disc_1",
                        "name": "Discord Native",
                        "buttons": {
                            "0": {
                                "id": "btn_disc_home",
                                "label": "Main Deck",
                                "icon": {"type": "svg", "value": "home"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "profile", "profile_id": "prof_main"},
                            },
                            "1": {
                                "id": "btn_disc_mute",
                                "label": "Discord Mute",
                                "icon": {"type": "svg", "value": "mic-off"},
                                "color": "#991b1b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "shift", "m"], "hold_ms": 50},
                            },
                            "2": {
                                "id": "btn_disc_deafen",
                                "label": "Deafen",
                                "icon": {"type": "svg", "value": "headphones"},
                                "color": "#9a3412",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "shift", "d"], "hold_ms": 50},
                            },
                            "3": {
                                "id": "btn_disc_sys_mic",
                                "label": "OS Mic Live",
                                "active_label": "OS Mic Off",
                                "icon": {"type": "svg", "value": "mic"},
                                "active_icon": {"type": "svg", "value": "mic-off"},
                                "color": "#14532d",
                                "active_color": "#b91c1c",
                                "text_color": "#ffffff",
                                "type": "toggle",
                                "state_binding": "mic_mute",
                                "action": {"type": "mic", "mode": "toggle_mute"},
                            },
                            "4": {
                                "id": "btn_disc_sb_panel",
                                "label": "Soundboard",
                                "icon": {"type": "svg", "value": "music"},
                                "color": "#4338ca",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "shift", "b"], "hold_ms": 50},
                            },
                            "5": {
                                "id": "btn_disc_sb_overlay",
                                "label": "SB Overlay",
                                "icon": {"type": "svg", "value": "sparkles"},
                                "color": "#6d28d9",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "`"], "hold_ms": 50},
                            },
                            "6": {
                                "id": "btn_disc_focus",
                                "label": "Focus Discord",
                                "icon": {"type": "svg", "value": "message-square"},
                                "color": "#3730a3",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {
                                    "type": "launch",
                                    "target": "",
                                    "focus_if_running": True,
                                    "process_match": "Discord.exe",
                                    "title_match": "Discord",
                                },
                            },
                            "7": {
                                "id": "btn_disc_overlay",
                                "label": "Game Overlay",
                                "icon": {"type": "svg", "value": "layers"},
                                "color": "#1e3a8a",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["shift", "`"], "hold_ms": 50},
                            },
                            "8": {
                                "id": "btn_disc_quick_switch",
                                "label": "Quick Switch",
                                "icon": {"type": "svg", "value": "zap"},
                                "color": "#0369a1",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "k"], "hold_ms": 45},
                            },
                            "9": {
                                "id": "btn_disc_answer",
                                "label": "Answer Call",
                                "icon": {"type": "svg", "value": "play"},
                                "color": "#166534",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "enter"], "hold_ms": 45},
                            },
                            "10": {
                                "id": "btn_disc_vol_dn",
                                "label": "Vol -",
                                "icon": {"type": "svg", "value": "volume-1"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "volume", "mode": "down", "step": 6},
                            },
                            "11": {
                                "id": "btn_disc_vol_up",
                                "label": "Vol +",
                                "icon": {"type": "svg", "value": "volume-2"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "volume", "mode": "up", "step": 6},
                            },
                            "12": {
                                "id": "btn_disc_vol_mute",
                                "label": "Audio On",
                                "active_label": "Muted",
                                "icon": {"type": "svg", "value": "volume-2"},
                                "active_icon": {"type": "svg", "value": "volume-x"},
                                "color": "#1e3a5f",
                                "active_color": "#7f1d1d",
                                "text_color": "#ffffff",
                                "type": "toggle",
                                "state_binding": "master_mute",
                                "action": {"type": "volume", "mode": "toggle_mute"},
                            },
                            "13": {
                                "id": "btn_disc_audio_switch",
                                "label": "Switch Audio",
                                "icon": {"type": "svg", "value": "headphones"},
                                "color": "#312e81",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "audio_device", "mode": "cycle", "devices": []},
                            },
                            "14": {
                                "id": "btn_disc_disconnect",
                                "label": "Leave Voice",
                                "icon": {"type": "svg", "value": "power"},
                                "color": "#7f1d1d",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["ctrl", "shift", "h"], "hold_ms": 50},
                            },
                        },
                    }
                ],
            },
            {
                "id": "prof_gaming",
                "name": "Gaming",
                "cols": 6,
                "rows": 4,
                "auto_switch_apps": [],
                "pages": [
                    {
                        "id": "page_game_1",
                        "name": "In-Game",
                        "buttons": {
                            "0": {
                                "id": "btn_game_home",
                                "label": "Main Deck",
                                "icon": {"type": "svg", "value": "home"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "profile", "profile_id": "prof_main"},
                            },
                            "1": {
                                "id": "btn_game_clip",
                                "label": "Save Clip",
                                "icon": {"type": "svg", "value": "video"},
                                "color": "#7c3aed",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "hotkey", "keys": ["alt", "f10"], "hold_ms": 55},
                            },
                            "2": {
                                "id": "btn_game_mic",
                                "label": "Mic Live",
                                "active_label": "Mic Muted",
                                "icon": {"type": "svg", "value": "mic"},
                                "active_icon": {"type": "svg", "value": "mic-off"},
                                "color": "#14532d",
                                "active_color": "#991b1b",
                                "text_color": "#ffffff",
                                "type": "toggle",
                                "state_binding": "mic_mute",
                                "action": {"type": "mic", "mode": "toggle_mute"},
                            },
                            "3": {
                                "id": "btn_game_vol_dn",
                                "label": "Vol -",
                                "icon": {"type": "svg", "value": "volume-1"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "volume", "mode": "down", "step": 5},
                            },
                            "4": {
                                "id": "btn_game_vol_up",
                                "label": "Vol +",
                                "icon": {"type": "svg", "value": "volume-2"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "volume", "mode": "up", "step": 5},
                            },
                            "5": {
                                "id": "btn_game_play",
                                "label": "Music",
                                "icon": {"type": "svg", "value": "play"},
                                "color": "#065f46",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "media", "mode": "play_pause"},
                            },
                        },
                    }
                ],
            },
            {
                "id": "prof_studio",
                "name": "Studio & Monitor",
                "cols": 5,
                "rows": 3,
                "auto_switch_apps": ["obs64.exe"],
                "pages": [
                    {
                        "id": "page_studio_1",
                        "name": "Monitor & Tools",
                        "buttons": {
                            "0": {
                                "id": "btn_st_home",
                                "label": "Main Deck",
                                "icon": {"type": "svg", "value": "home"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "profile", "profile_id": "prof_main"},
                            },
                            "1": {
                                "id": "btn_w_cpu",
                                "label": "CPU",
                                "icon": {"type": "svg", "value": "cpu"},
                                "color": "#172554",
                                "text_color": "#ffffff",
                                "type": "widget",
                                "widget_kind": "cpu",
                            },
                            "2": {
                                "id": "btn_w_ram",
                                "label": "RAM",
                                "icon": {"type": "svg", "value": "layers"},
                                "color": "#1e1b4b",
                                "text_color": "#ffffff",
                                "type": "widget",
                                "widget_kind": "ram",
                            },
                            "3": {
                                "id": "btn_w_gpu",
                                "label": "GPU",
                                "icon": {"type": "svg", "value": "flame"},
                                "color": "#3b0764",
                                "text_color": "#ffffff",
                                "type": "widget",
                                "widget_kind": "gpu",
                            },
                            "4": {
                                "id": "btn_w_net",
                                "label": "Network",
                                "icon": {"type": "svg", "value": "wifi"},
                                "color": "#064e3b",
                                "text_color": "#ffffff",
                                "type": "widget",
                                "widget_kind": "net",
                            },
                            "5": {
                                "id": "btn_w_nowplaying",
                                "label": "Now Playing",
                                "icon": {"type": "svg", "value": "music"},
                                "color": "#14532d",
                                "text_color": "#ffffff",
                                "type": "widget",
                                "widget_kind": "now_playing",
                            },
                            "6": {
                                "id": "btn_app_vol_dn",
                                "label": "App Vol -",
                                "icon": {"type": "svg", "value": "volume-1"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "app_volume", "app": "__active__", "mode": "down", "step": 10},
                            },
                            "7": {
                                "id": "btn_app_vol_up",
                                "label": "App Vol +",
                                "icon": {"type": "svg", "value": "volume-2"},
                                "color": "#1f2937",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "app_volume", "app": "__active__", "mode": "up", "step": 10},
                            },
                            "8": {
                                "id": "btn_app_mute",
                                "label": "Mute App",
                                "icon": {"type": "svg", "value": "volume-x"},
                                "color": "#7f1d1d",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "app_volume", "app": "__active__", "mode": "toggle_mute"},
                            },
                            "9": {
                                "id": "btn_pomodoro",
                                "label": "Focus 25m",
                                "icon": {"type": "svg", "value": "clock"},
                                "color": "#9a3412",
                                "text_color": "#ffffff",
                                "type": "timer",
                                "duration_sec": 1500,
                            },
                            "10": {
                                "id": "btn_win_left",
                                "label": "Snap Left",
                                "icon": {"type": "svg", "value": "arrow-left"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "window", "mode": "snap_left"},
                            },
                            "11": {
                                "id": "btn_win_right",
                                "label": "Snap Right",
                                "icon": {"type": "svg", "value": "arrow-right"},
                                "color": "#1e293b",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "window", "mode": "snap_right"},
                            },
                            "12": {
                                "id": "btn_win_mon",
                                "label": "Next Monitor",
                                "icon": {"type": "svg", "value": "monitor"},
                                "color": "#0369a1",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "window", "mode": "next_monitor"},
                            },
                            "13": {
                                "id": "btn_dark_mode",
                                "label": "Dark / Light",
                                "icon": {"type": "svg", "value": "moon"},
                                "color": "#312e81",
                                "text_color": "#ffffff",
                                "type": "action",
                                "action": {"type": "display", "mode": "toggle_dark_mode"},
                            },
                            "14": {
                                "id": "btn_obs_folder",
                                "label": "OBS Studio",
                                "icon": {"type": "svg", "value": "video"},
                                "color": "#4c1d95",
                                "text_color": "#ffffff",
                                "type": "folder",
                                "folder": {
                                    "name": "OBS Studio",
                                    "buttons": {
                                        "1": {
                                            "id": "btn_obs_rec",
                                            "label": "Record",
                                            "active_label": "REC ●",
                                            "icon": {"type": "svg", "value": "video"},
                                            "active_icon": {"type": "svg", "value": "video"},
                                            "color": "#27272a",
                                            "active_color": "#dc2626",
                                            "text_color": "#ffffff",
                                            "type": "toggle",
                                            "state_binding": "obs_record",
                                            "action": {"type": "obs", "mode": "toggle_record"},
                                        },
                                        "2": {
                                            "id": "btn_obs_stream",
                                            "label": "Stream",
                                            "active_label": "LIVE ●",
                                            "icon": {"type": "svg", "value": "radio"},
                                            "active_icon": {"type": "svg", "value": "radio"},
                                            "color": "#27272a",
                                            "active_color": "#dc2626",
                                            "text_color": "#ffffff",
                                            "type": "toggle",
                                            "state_binding": "obs_stream",
                                            "action": {"type": "obs", "mode": "toggle_stream"},
                                        },
                                        "3": {
                                            "id": "btn_obs_replay",
                                            "label": "Save Replay",
                                            "icon": {"type": "svg", "value": "bookmark"},
                                            "color": "#6d28d9",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "obs", "mode": "save_replay"},
                                        },
                                        "4": {
                                            "id": "btn_obs_stop_sfx",
                                            "label": "Stop Sounds",
                                            "icon": {"type": "svg", "value": "square"},
                                            "color": "#7f1d1d",
                                            "text_color": "#ffffff",
                                            "type": "action",
                                            "action": {"type": "soundboard", "mode": "stop_all"},
                                        },
                                    },
                                },
                            },
                        },
                    }
                ],
            },
        ],
    }


class ConfigStore:
    """Thread-safe JSON config and pairing credential store."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
        self._config = self._load_or_init_config()
        self._auth = self._load_or_init_auth()
        try:
            workspace_store.sync_workspace_from_config(DATA_DIR, self._config)
        except Exception:
            pass

    @staticmethod
    def _ensure_v2_fields(cfg: Dict[str, Any]) -> Dict[str, Any]:
        if not isinstance(cfg.get("templates"), list):
            cfg["templates"] = [
                {
                    "id": "tpl_danger_toggle",
                    "name": "Danger Toggle",
                    "color": "#1e293b",
                    "active_color": "#dc2626",
                    "text_color": "#ffffff",
                    "icon_fit": "contain",
                    "type": "toggle",
                },
                {
                    "id": "tpl_accent_action",
                    "name": "Accent Action",
                    "color": "#312e81",
                    "active_color": "#4f46e5",
                    "text_color": "#ffffff",
                    "icon_fit": "contain",
                    "type": "action",
                },
            ]
        if not isinstance(cfg.get("global_layers"), list):
            cfg["global_layers"] = [
                {
                    "id": "layer_global_dock",
                    "name": "Global Dock Bar",
                    "anchor": "bottom",
                    "enabled": False,
                    "excluded_profiles": [],
                    "buttons": {
                        "0": {
                            "id": "btn_g_mic",
                            "label": "Mic",
                            "active_label": "Muted",
                            "icon": {"type": "svg", "value": "mic"},
                            "active_icon": {"type": "svg", "value": "mic-off"},
                            "color": "#14532d",
                            "active_color": "#991b1b",
                            "text_color": "#ffffff",
                            "type": "toggle",
                            "state_binding": "mic_mute",
                            "action": {"type": "mic", "mode": "toggle_mute"},
                        },
                        "1": {
                            "id": "btn_g_mute",
                            "label": "Audio",
                            "active_label": "Muted",
                            "icon": {"type": "svg", "value": "volume-2"},
                            "active_icon": {"type": "svg", "value": "volume-x"},
                            "color": "#1e3a5f",
                            "active_color": "#7f1d1d",
                            "text_color": "#ffffff",
                            "type": "toggle",
                            "state_binding": "master_mute",
                            "action": {"type": "volume", "mode": "toggle_mute"},
                        },
                        "2": {
                            "id": "btn_g_stop_sfx",
                            "label": "Stop SFX",
                            "icon": {"type": "svg", "value": "square"},
                            "color": "#4c1d95",
                            "text_color": "#ffffff",
                            "type": "action",
                            "action": {"type": "soundboard", "mode": "stop_all"},
                        },
                        "3": {
                            "id": "btn_g_clock",
                            "label": "Clock",
                            "icon": {"type": "svg", "value": "clock"},
                            "color": "#18181b",
                            "text_color": "#ffffff",
                            "type": "widget",
                            "widget_kind": "clock",
                        },
                    },
                }
            ]
        if not isinstance(cfg.get("variables"), dict):
            cfg["variables"] = {}
        return cfg

    def _load_or_init_config(self) -> Dict[str, Any]:
        if CONFIG_PATH.exists():
            try:
                data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
                if isinstance(data, dict) and "profiles" in data:
                    return self._ensure_v2_fields(data)
            except Exception:
                pass
        cfg = self._ensure_v2_fields(build_default_config())
        self._save_json(CONFIG_PATH, cfg)
        return cfg

    def _load_or_init_auth(self) -> Dict[str, Any]:
        if AUTH_PATH.exists():
            try:
                data = json.loads(AUTH_PATH.read_text(encoding="utf-8"))
                if isinstance(data, dict) and data.get("pin") and isinstance(data.get("tokens"), list):
                    return data
            except Exception:
                pass
        auth = {
            "pin": f"{secrets.randbelow(900000) + 100000}",
            "tokens": [],
        }
        self._save_json(AUTH_PATH, auth)
        return auth

    @staticmethod
    def _save_json(path: Path, payload: Dict[str, Any]) -> None:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)

    def get_config(self) -> Dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._config)

    def get_public_config(self) -> Dict[str, Any]:
        """Return a deep copy of config with sensitive secrets (e.g. OBS password) redacted."""
        cfg = self.get_config()
        obs = (cfg.get("settings") or {}).get("obs")
        if isinstance(obs, dict):
            has_pw = bool(obs.get("password"))
            obs["password"] = ""
            obs["has_password"] = has_pw
        return cfg

    @staticmethod
    def _validate_buttons_map(buttons: Any, depth: int = 0) -> None:
        if depth > 6:
            raise ValueError("Folder nesting depth exceeds maximum (6)")
        if not isinstance(buttons, dict):
            raise ValueError("Invalid buttons map")
        if len(buttons) > 500:
            raise ValueError("Too many buttons on a single page (max 500)")
        for btn in buttons.values():
            if not isinstance(btn, dict):
                raise ValueError("Invalid button entry")
            for icon_key in ("icon", "active_icon"):
                ic = btn.get(icon_key)
                if isinstance(ic, dict) and ic.get("type") == "image":
                    val = str(ic.get("value") or "").strip()
                    if val and not (val.startswith("/uploads/") or val.startswith("https://") or val.startswith("http://")):
                        raise ValueError("Custom image icon URL must start with /uploads/, http://, or https://")
            if btn.get("type") == "folder" and isinstance(btn.get("folder"), dict):
                ConfigStore._validate_buttons_map(btn["folder"].get("buttons") or {}, depth + 1)

    def save_config(self, new_config: Dict[str, Any]) -> Dict[str, Any]:
        if not isinstance(new_config, dict) or not isinstance(new_config.get("profiles"), list):
            raise ValueError("Invalid config: must include a 'profiles' array")
        profiles = new_config["profiles"]
        if len(profiles) == 0 or len(profiles) > 50:
            raise ValueError("Config must contain between 1 and 50 profiles")

        for prof in profiles:
            if not isinstance(prof, dict) or not isinstance(prof.get("pages"), list):
                raise ValueError("Each profile must be an object with a 'pages' array")
            cols = int(prof.get("cols", 5))
            rows = int(prof.get("rows", 3))
            if cols < 1 or rows < 1 or cols * rows > 500:
                raise ValueError("Grid size must be at least 1×1 and at most 500 tiles per page")
            if len(prof["pages"]) == 0 or len(prof["pages"]) > 50:
                raise ValueError("Each profile must contain between 1 and 50 pages")
            for page in prof["pages"]:
                if not isinstance(page, dict):
                    raise ValueError("Invalid page entry")
                self._validate_buttons_map(page.get("buttons") or {}, depth=0)

        with self._lock:
            sanitized = copy.deepcopy(new_config)
            # Preserve existing stored OBS password if incoming payload redacted/left it blank
            old_obs = (self._config.get("settings") or {}).get("obs") or {}
            new_obs = (sanitized.get("settings") or {}).get("obs")
            if isinstance(new_obs, dict):
                clear_pw = bool(new_obs.pop("clear_password", False))
                new_obs.pop("has_password", None)
                if not clear_pw and not new_obs.get("password") and old_obs.get("password"):
                    new_obs["password"] = old_obs["password"]

            self._config = self._ensure_v2_fields(sanitized)
            self._save_json(CONFIG_PATH, self._config)
            try:
                workspace_store.sync_workspace_from_config(DATA_DIR, self._config)
            except Exception:
                pass
            return copy.deepcopy(self._config)

    def create_snapshot(self, label: str = "Manual Snapshot") -> Dict[str, Any]:
        with self._lock:
            return workspace_store.create_snapshot(DATA_DIR, self._config, label=label)

    def list_snapshots(self) -> List[Dict[str, Any]]:
        return workspace_store.list_snapshots(DATA_DIR)

    def diff_snapshot(self, snap_id: str) -> Optional[Dict[str, Any]]:
        snap = workspace_store.load_snapshot(DATA_DIR, snap_id)
        if not snap:
            return None
        with self._lock:
            diff = workspace_store.diff_configs(snap.get("config") or {}, self._config)
        return {
            "id": snap.get("id", snap_id),
            "label": snap.get("label", snap_id),
            "created_at": snap.get("created_at", ""),
            "diff": diff,
        }

    def rollback_snapshot(self, snap_id: str) -> Optional[Dict[str, Any]]:
        snap = workspace_store.load_snapshot(DATA_DIR, snap_id)
        if not snap or not isinstance(snap.get("config"), dict):
            return None
        with self._lock:
            workspace_store.create_snapshot(DATA_DIR, self._config, label=f"pre-rollback-{snap_id[:15]}")
            restored = self.save_config(snap["config"])
            return restored

    def reset_config(self) -> Dict[str, Any]:
        with self._lock:
            self._config = build_default_config()
            self._save_json(CONFIG_PATH, self._config)
            return copy.deepcopy(self._config)

    def get_pin(self) -> str:
        with self._lock:
            return str(self._auth["pin"])

    def regenerate_pin(self, revoke_tokens: bool = False) -> str:
        with self._lock:
            self._auth["pin"] = f"{secrets.randbelow(900000) + 100000}"
            if revoke_tokens:
                self._auth["tokens"] = []
            self._save_json(AUTH_PATH, self._auth)
            return str(self._auth["pin"])

    def pair_with_pin(self, pin: str) -> str | None:
        with self._lock:
            if secrets.compare_digest(pin.strip(), str(self._auth["pin"])):
                token = secrets.token_urlsafe(32)
                tokens = list(self._auth.get("tokens", []))
                tokens.append(token)
                # Keep the 16 most recent paired devices
                self._auth["tokens"] = tokens[-16:]
                self._save_json(AUTH_PATH, self._auth)
                return token
            return None

    def is_valid_token(self, token: str | None) -> bool:
        if not token:
            return False
        with self._lock:
            return any(secrets.compare_digest(token, t) for t in self._auth.get("tokens", []))

    def find_button(self, profile_id: str, button_id: str) -> Dict[str, Any] | None:
        """Recursively find a button inside a profile's pages and nested folders."""
        with self._lock:
            profile = next((p for p in self._config.get("profiles", []) if p.get("id") == profile_id), None)
            if not profile:
                return None

            def _search_buttons(buttons_map: Dict[str, Any]) -> Dict[str, Any] | None:
                for btn in buttons_map.values():
                    if not isinstance(btn, dict):
                        continue
                    if btn.get("id") == button_id:
                        return copy.deepcopy(btn)
                    if btn.get("type") == "folder" and isinstance(btn.get("folder"), dict):
                        found = _search_buttons(btn["folder"].get("buttons", {}))
                        if found:
                            return found
                return None

            for page in profile.get("pages", []):
                found = _search_buttons(page.get("buttons", {}))
                if found:
                    return found

            # Also search persistent global layers
            for layer in self._config.get("global_layers", []):
                if not isinstance(layer, dict):
                    continue
                found = _search_buttons(layer.get("buttons", {}))
                if found:
                    return found
            return None
