"""
Git-friendly YAML workspace synchronization, atomic snapshots, visual diffing,
and one-click rollback for Tactil.
"""

from __future__ import annotations

import copy
import datetime
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

SAFE_SLUG_RE = re.compile(r"[^a-z0-9_-]+")
VALID_SNAP_ID_RE = re.compile(r"^[A-Za-z0-9._-]{3,120}$")


def _slugify(name: str, fallback: str = "item") -> str:
    slug = SAFE_SLUG_RE.sub("-", (name or "").strip().lower()).strip("-")
    return slug[:48] or fallback


def _redact_for_workspace(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Strip plaintext secrets before writing to Git-friendly YAML files."""
    clean = copy.deepcopy(cfg)
    obs = (clean.get("settings") or {}).get("obs")
    if isinstance(obs, dict):
        pw = str(obs.get("password") or "")
        # Keep vault references like {{secret:obs_password}}, strip raw plaintext
        if pw and not (pw.startswith("{{secret:") and pw.endswith("}}")):
            obs["password"] = ""
            obs["has_password"] = True
    return clean


def _dump_yaml(data: Any) -> str:
    return yaml.safe_dump(
        data,
        sort_keys=True,
        allow_unicode=True,
        default_flow_style=False,
        indent=2,
        width=120,
    )


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def sync_workspace_from_config(data_dir: Path, cfg: Dict[str, Any]) -> Path:
    """
    Mirror the active configuration into deterministic, Git-friendly YAML files
    under `data/workspace/` (manifest.yaml, templates/*.yaml, layers/*.yaml, profiles/*.yaml).
    """
    ws_dir = data_dir / "workspace"
    profiles_dir = ws_dir / "profiles"
    templates_dir = ws_dir / "templates"
    layers_dir = ws_dir / "layers"
    for d in (ws_dir, profiles_dir, templates_dir, layers_dir):
        d.mkdir(parents=True, exist_ok=True)

    clean = _redact_for_workspace(cfg)
    profiles = clean.get("profiles") or []
    templates = clean.get("templates") or []
    layers = clean.get("global_layers") or []

    # Write profiles/<slug>.yaml
    expected_profile_files = set()
    profile_order: List[str] = []
    for idx, prof in enumerate(profiles):
        if not isinstance(prof, dict):
            continue
        pid = str(prof.get("id") or f"prof_{idx}")
        slug = f"{_slugify(str(prof.get('name') or pid), 'profile')}_{pid[-6:]}"
        fname = f"{slug}.yaml"
        expected_profile_files.add(fname)
        profile_order.append(fname)
        payload = {"schema_version": 2, **prof}
        _atomic_write(profiles_dir / fname, _dump_yaml(payload))

    for stale in profiles_dir.glob("*.yaml"):
        if stale.name not in expected_profile_files:
            stale.unlink(missing_ok=True)

    # Write templates/<slug>.yaml
    expected_tpl_files = set()
    for idx, tpl in enumerate(templates):
        if not isinstance(tpl, dict):
            continue
        tid = str(tpl.get("id") or f"tpl_{idx}")
        slug = f"{_slugify(str(tpl.get('name') or tid), 'template')}_{tid[-6:]}"
        fname = f"{slug}.yaml"
        expected_tpl_files.add(fname)
        _atomic_write(templates_dir / fname, _dump_yaml({"schema_version": 2, **tpl}))

    for stale in templates_dir.glob("*.yaml"):
        if stale.name not in expected_tpl_files:
            stale.unlink(missing_ok=True)

    # Write layers/<slug>.yaml
    expected_layer_files = set()
    for idx, layer in enumerate(layers):
        if not isinstance(layer, dict):
            continue
        lid = str(layer.get("id") or f"layer_{idx}")
        slug = f"{_slugify(str(layer.get('name') or lid), 'layer')}_{lid[-6:]}"
        fname = f"{slug}.yaml"
        expected_layer_files.add(fname)
        _atomic_write(layers_dir / fname, _dump_yaml({"schema_version": 2, **layer}))

    for stale in layers_dir.glob("*.yaml"):
        if stale.name not in expected_layer_files:
            stale.unlink(missing_ok=True)

    # Write manifest.yaml
    manifest = {
        "schema_version": 2,
        "settings": clean.get("settings") or {},
        "variables": clean.get("variables") or {},
        "profile_files": profile_order,
    }
    _atomic_write(ws_dir / "manifest.yaml", _dump_yaml(manifest))
    return ws_dir


def _count_tiles(cfg: Dict[str, Any]) -> int:
    total = 0
    for prof in cfg.get("profiles") or []:
        for pg in prof.get("pages") or []:
            total += len(pg.get("buttons") or {})
    return total


def create_snapshot(data_dir: Path, cfg: Dict[str, Any], label: str = "manual", max_keep: int = 30) -> Dict[str, Any]:
    """Save an atomic, secret-redacted snapshot to `data/snapshots/`."""
    snap_dir = data_dir / "snapshots"
    snap_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    slug = _slugify(label, "snapshot")
    snap_id = f"{ts}_{slug}"
    path = snap_dir / f"{snap_id}.json"

    envelope = {
        "id": snap_id,
        "label": label or "Manual Snapshot",
        "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "config": _redact_for_workspace(cfg),
    }
    raw = json.dumps(envelope, indent=2, sort_keys=True, ensure_ascii=False)
    _atomic_write(path, raw)

    # Prune oldest snapshots beyond max_keep
    all_snaps = sorted(snap_dir.glob("*.json"), key=lambda p: p.name, reverse=True)
    for old in all_snaps[max_keep:]:
        old.unlink(missing_ok=True)

    return {
        "id": snap_id,
        "label": envelope["label"],
        "created_at": envelope["created_at"],
        "profile_count": len((cfg.get("profiles") or [])),
        "tile_count": _count_tiles(cfg),
        "size_kb": max(1, round(len(raw.encode("utf-8")) / 1024)),
    }


def list_snapshots(data_dir: Path) -> List[Dict[str, Any]]:
    snap_dir = data_dir / "snapshots"
    if not snap_dir.exists():
        return []
    out: List[Dict[str, Any]] = []
    for path in sorted(snap_dir.glob("*.json"), key=lambda p: p.name, reverse=True):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            cfg = data.get("config") or {}
            out.append(
                {
                    "id": str(data.get("id") or path.stem),
                    "label": str(data.get("label") or path.stem),
                    "created_at": str(data.get("created_at") or ""),
                    "profile_count": len(cfg.get("profiles") or []),
                    "tile_count": _count_tiles(cfg),
                    "size_kb": max(1, round(path.stat().st_size / 1024)),
                }
            )
        except Exception:
            continue
    return out


def load_snapshot(data_dir: Path, snap_id: str) -> Optional[Dict[str, Any]]:
    if not VALID_SNAP_ID_RE.match(snap_id or ""):
        return None
    snap_dir = (data_dir / "snapshots").resolve()
    target = (snap_dir / f"{snap_id}.json").resolve()
    if target.parent != snap_dir or not target.is_file():
        return None
    try:
        return json.loads(target.read_text(encoding="utf-8"))
    except Exception:
        return None


def diff_configs(old_cfg: Dict[str, Any], new_cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Compute a human-readable structural diff between two configs (snapshot vs current)."""
    old_clean = _redact_for_workspace(old_cfg or {})
    new_clean = _redact_for_workspace(new_cfg or {})

    old_profs = {p.get("id"): p for p in (old_clean.get("profiles") or []) if isinstance(p, dict)}
    new_profs = {p.get("id"): p for p in (new_clean.get("profiles") or []) if isinstance(p, dict)}

    added_profiles: List[str] = []
    removed_profiles: List[str] = []
    changed_tiles: List[Dict[str, Any]] = []

    for pid, p in new_profs.items():
        if pid not in old_profs:
            added_profiles.append(str(p.get("name") or pid))
    for pid, p in old_profs.items():
        if pid not in new_profs:
            removed_profiles.append(str(p.get("name") or pid))

    for pid in set(old_profs.keys()) & set(new_profs.keys()):
        op, np_ = old_profs[pid], new_profs[pid]
        pname = str(np_.get("name") or pid)
        old_pages = {pg.get("id") or f"idx_{i}": pg for i, pg in enumerate(op.get("pages") or [])}
        new_pages = {pg.get("id") or f"idx_{i}": pg for i, pg in enumerate(np_.get("pages") or [])}

        for pg_id in set(old_pages.keys()) | set(new_pages.keys()):
            o_btns = (old_pages.get(pg_id) or {}).get("buttons") or {}
            n_btns = (new_pages.get(pg_id) or {}).get("buttons") or {}
            pg_name = str((new_pages.get(pg_id) or old_pages.get(pg_id) or {}).get("name") or pg_id)

            for slot in sorted(set(o_btns.keys()) | set(n_btns.keys()), key=lambda s: int(s) if str(s).isdigit() else 999):
                ob = o_btns.get(slot)
                nb = n_btns.get(slot)
                if ob is None and nb is not None:
                    changed_tiles.append({"change": "added", "profile": pname, "page": pg_name, "slot": slot, "label": nb.get("label") or f"Slot {slot}"})
                elif ob is not None and nb is None:
                    changed_tiles.append({"change": "removed", "profile": pname, "page": pg_name, "slot": slot, "label": ob.get("label") or f"Slot {slot}"})
                elif json.dumps(ob, sort_keys=True) != json.dumps(nb, sort_keys=True):
                    changed_tiles.append({"change": "modified", "profile": pname, "page": pg_name, "slot": slot, "label": nb.get("label") or ob.get("label") or f"Slot {slot}"})

    old_tpls = {t.get("id"): t for t in (old_clean.get("templates") or []) if isinstance(t, dict)}
    new_tpls = {t.get("id"): t for t in (new_clean.get("templates") or []) if isinstance(t, dict)}
    templates_changed = json.dumps(old_tpls, sort_keys=True) != json.dumps(new_tpls, sort_keys=True)

    layers_changed = json.dumps(old_clean.get("global_layers") or [], sort_keys=True) != json.dumps(
        new_clean.get("global_layers") or [], sort_keys=True
    )

    return {
        "added_profiles": added_profiles,
        "removed_profiles": removed_profiles,
        "changed_tiles": changed_tiles[:150],
        "total_tile_changes": len(changed_tiles),
        "templates_changed": templates_changed,
        "layers_changed": layers_changed,
        "has_changes": bool(added_profiles or removed_profiles or changed_tiles or templates_changed or layers_changed),
    }
