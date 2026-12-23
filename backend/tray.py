"""
Optional Windows System Tray icon for Tactil using pystray + Pillow.
"""

from __future__ import annotations

import webbrowser
from typing import Callable

from PIL import Image, ImageDraw
import pystray

from backend.config_store import RESOURCE_DIR


def create_deck_icon_image(size: int = 64) -> Image.Image:
    """Load the official Tactil app icon (falling back to a vector grid if missing)."""
    for candidate in (RESOURCE_DIR / "frontend" / "icons" / "icon-192.png", RESOURCE_DIR / "desktop" / "icons" / "icon.png"):
        if candidate.is_file():
            try:
                return Image.open(candidate).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
            except Exception:
                pass
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = max(2, size // 16)
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=size // 5,
        fill=(18, 18, 24, 255),
        outline=(99, 102, 241, 255),
        width=max(2, size // 24),
    )

    colors = [
        (99, 102, 241, 255),
        (16, 185, 129, 255),
        (239, 68, 68, 255),
        (139, 92, 246, 255),
        (14, 165, 233, 255),
        (245, 158, 11, 255),
    ]
    margin = size * 0.2
    gap = size * 0.06
    cols, rows = 3, 2
    cell_w = (size - 2 * margin - (cols - 1) * gap) / cols
    cell_h = (size - 2 * margin - (rows - 1) * gap) / rows

    idx = 0
    for r in range(rows):
        for c in range(cols):
            x0 = margin + c * (cell_w + gap)
            y0 = margin + r * (cell_h + gap)
            draw.rounded_rectangle(
                [x0, y0, x0 + cell_w, y0 + cell_h],
                radius=max(2, size // 20),
                fill=colors[idx % len(colors)],
            )
            idx += 1
    return img


def run_tray_icon(port: int, on_quit: Callable[[], None]) -> None:
    """Block on the Windows system tray icon loop until the user clicks Quit."""
    editor_url = f"http://localhost:{port}/editor"
    deck_url = f"http://localhost:{port}/"

    def open_editor(_icon, _item):
        webbrowser.open(editor_url)

    def open_deck(_icon, _item):
        webbrowser.open(deck_url)

    def quit_app(icon, _item):
        icon.stop()
        on_quit()

    menu = pystray.Menu(
        pystray.MenuItem("Open Deck Editor", open_editor, default=True),
        pystray.MenuItem("Open Deck View", open_deck),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Quit Tactil", quit_app),
    )
    icon = pystray.Icon("Tactil", create_deck_icon_image(64), f"Tactil (:{port})", menu)
    icon.run()
