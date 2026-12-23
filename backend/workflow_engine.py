"""
DAG Workflow Execution Engine with static cycle validation, conditional branching,
bounded loops, local/global variables, timeout protection, and dry-run step debugger.
"""

from __future__ import annotations

import asyncio
import copy
import re
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

TEMPLATE_VAR_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")
MAX_WORKFLOW_TIMEOUT_MS = 60000
MAX_LOOP_ITERATIONS = 50
MAX_TOTAL_STEPS = 120


def validate_workflow(workflow: Dict[str, Any]) -> Tuple[bool, List[str]]:
    """
    Statically validate a DAG workflow:
    - Entry node exists
    - Every referenced next/then/else/fallback_node target exists
    - No unbounded cycles exist among non-loop nodes (Kahn's topological sort)
    """
    errors: List[str] = []
    if not isinstance(workflow, dict):
        return False, ["Workflow must be an object"]

    nodes = workflow.get("nodes")
    if not isinstance(nodes, dict) or not nodes:
        return False, ["Workflow must define at least one node"]

    entry = str(workflow.get("entry") or "").strip()
    if not entry or entry not in nodes:
        errors.append(f"Entry node '{entry}' does not exist")

    # Build adjacency list & verify targets
    indegree: Dict[str, int] = {nid: 0 for nid in nodes}
    adj: Dict[str, List[str]] = {nid: [] for nid in nodes}

    for nid, node in nodes.items():
        if not isinstance(node, dict):
            errors.append(f"Node '{nid}' must be an object")
            continue
        kind = str(node.get("kind") or "action").lower()
        if kind not in ("action", "condition", "delay", "set_var", "loop"):
            errors.append(f"Node '{nid}' has unsupported kind '{kind}'")

        targets: List[str] = []
        for edge_key in ("next", "then", "else", "body", "fallback_node"):
            tgt = node.get(edge_key)
            if tgt is None or tgt == "":
                continue
            tgt_str = str(tgt)
            if tgt_str not in nodes:
                errors.append(f"Node '{nid}.{edge_key}' points to missing node '{tgt_str}'")
            else:
                targets.append(tgt_str)

        for tgt_str in targets:
            adj[nid].append(tgt_str)
            indegree[tgt_str] = indegree.get(tgt_str, 0) + 1

    # Kahn's algorithm to detect cycles
    queue = [nid for nid, deg in indegree.items() if deg == 0]
    visited = 0
    while queue:
        cur = queue.pop(0)
        visited += 1
        for nxt in adj.get(cur, []):
            indegree[nxt] -= 1
            if indegree[nxt] == 0:
                queue.append(nxt)

    if visited < len(nodes):
        errors.append("Cycle detected in workflow graph (use a bounded 'loop' node instead of cyclic edges)")

    return len(errors) == 0, errors


def _lookup_path(context: Dict[str, Any], dotted: str) -> Any:
    parts = dotted.split(".")
    cur: Any = context
    for part in parts:
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _resolve_scalar(val: Any, context: Dict[str, Any]) -> Any:
    if not isinstance(val, str):
        return val
    # Exact single expression like "{{state.obs.connected}}" preserves native type (bool/int/float)
    m = TEMPLATE_VAR_RE.fullmatch(val.strip())
    if m:
        key = m.group(1)
        if key.startswith("secret:"):
            return val  # Let vault resolve secrets at dispatch time only
        resolved = _lookup_path(context, key)
        return resolved if resolved is not None else ""

    def _sub(match: re.Match[str]) -> str:
        key = match.group(1)
        if key.startswith("secret:"):
            return match.group(0)
        res = _lookup_path(context, key)
        return "" if res is None else str(res)

    return TEMPLATE_VAR_RE.sub(_sub, val)


def interpolate_value(obj: Any, context: Dict[str, Any]) -> Any:
    if isinstance(obj, str):
        return _resolve_scalar(obj, context)
    if isinstance(obj, list):
        return [interpolate_value(item, context) for item in obj]
    if isinstance(obj, dict):
        return {k: interpolate_value(v, context) for k, v in obj.items()}
    return obj


def evaluate_condition(expr: Dict[str, Any], context: Dict[str, Any]) -> bool:
    if not isinstance(expr, dict):
        return bool(expr)
    op = str(expr.get("op") or "eq").lower()
    left = _resolve_scalar(expr.get("left"), context)
    right = _resolve_scalar(expr.get("right"), context)

    if op == "truthy":
        return bool(left)
    if op == "falsy":
        return not bool(left)
    if op == "eq":
        if isinstance(left, bool) or isinstance(right, bool):
            return str(left).lower() == str(right).lower()
        return left == right or str(left) == str(right)
    if op == "neq":
        return not evaluate_condition({"op": "eq", "left": left, "right": right}, context)
    if op == "contains":
        return str(right or "").lower() in str(left or "").lower()
    if op in ("gt", "gte", "lt", "lte"):
        try:
            lf, rf = float(left), float(right)
            if op == "gt":
                return lf > rf
            if op == "gte":
                return lf >= rf
            if op == "lt":
                return lf < rf
            return lf <= rf
        except (TypeError, ValueError):
            return False
    return False


async def run_workflow(
    workflow: Dict[str, Any],
    execute_action_fn: Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]],
    state_provider_fn: Callable[[], Dict[str, Any]],
    global_vars: Optional[Dict[str, Any]] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """
    Execute a DAG workflow with cycle/timeout/iteration guards and step trace recording.
    When `dry_run=True`, conditions and variables are evaluated live without firing
    side-effecting host actions.
    """
    valid, errors = validate_workflow(workflow)
    if not valid:
        return {"ok": False, "error": "; ".join(errors), "validation_errors": errors, "trace": []}

    timeout_ms = max(500, min(MAX_WORKFLOW_TIMEOUT_MS, int(workflow.get("timeout_ms", 15000))))
    error_policy = str(workflow.get("error_policy") or "abort").lower()
    nodes: Dict[str, Dict[str, Any]] = workflow.get("nodes") or {}

    local_vars: Dict[str, Any] = {}
    g_vars = global_vars if isinstance(global_vars, dict) else {}
    trace: List[Dict[str, Any]] = []
    warnings: List[str] = []

    started = time.monotonic()
    deadline = started + (timeout_ms / 1000.0)
    current_id: Optional[str] = str(workflow.get("entry") or "")
    steps_executed = 0

    def _build_ctx() -> Dict[str, Any]:
        return {
            "local": local_vars,
            "var": g_vars,
            "global": g_vars,
            "state": state_provider_fn() if state_provider_fn else {},
        }

    while current_id:
        if time.monotonic() > deadline:
            trace.append({"node_id": current_id, "kind": "timeout", "status": "error", "detail": f"Workflow exceeded {timeout_ms}ms timeout"})
            return {
                "ok": False,
                "error": f"Workflow timed out after {timeout_ms}ms",
                "dry_run": dry_run,
                "trace": trace,
                "local_vars": local_vars,
                "warnings": warnings,
            }

        steps_executed += 1
        if steps_executed > MAX_TOTAL_STEPS:
            return {
                "ok": False,
                "error": f"Workflow exceeded maximum step limit ({MAX_TOTAL_STEPS})",
                "dry_run": dry_run,
                "trace": trace,
                "local_vars": local_vars,
                "warnings": warnings,
            }

        node = nodes.get(current_id)
        if not node:
            break

        kind = str(node.get("kind") or "action").lower()
        t0 = time.monotonic()
        ctx = _build_ctx()

        if kind == "delay":
            ms = max(0, min(15000, int(node.get("delay_ms", 250))))
            if not dry_run and ms > 0:
                await asyncio.sleep(ms / 1000.0)
            dur = round((time.monotonic() - t0) * 1000, 1)
            trace.append({"node_id": current_id, "kind": "delay", "status": "ok", "duration_ms": dur, "detail": f"Wait {ms}ms" + (" (simulated)" if dry_run else "")})
            current_id = node.get("next")
            continue

        if kind == "set_var":
            scope = str(node.get("scope") or "local").lower()
            name = str(node.get("name") or "").strip()
            val = _resolve_scalar(node.get("value"), ctx)
            if name:
                if scope == "global":
                    g_vars[name] = val
                else:
                    local_vars[name] = val
            dur = round((time.monotonic() - t0) * 1000, 1)
            trace.append({"node_id": current_id, "kind": "set_var", "status": "ok", "duration_ms": dur, "detail": f"{scope}.{name} = {val!r}"})
            current_id = node.get("next")
            continue

        if kind == "condition":
            expr = node.get("expr") or {}
            passed = evaluate_condition(expr, ctx)
            nxt = node.get("then") if passed else node.get("else")
            dur = round((time.monotonic() - t0) * 1000, 1)
            trace.append(
                {
                    "node_id": current_id,
                    "kind": "condition",
                    "status": "ok",
                    "duration_ms": dur,
                    "branch": "then" if passed else "else",
                    "detail": f"Condition → {'TRUE (then)' if passed else 'FALSE (else)'}",
                }
            )
            current_id = nxt
            continue

        if kind == "loop":
            max_iter = max(1, min(MAX_LOOP_ITERATIONS, int(node.get("max_iterations", 5))))
            delay_ms = max(0, min(5000, int(node.get("delay_ms", 200))))
            until_expr = node.get("until")
            sub_action = node.get("action")
            iterations_run = 0
            met = False
            for i in range(max_iter):
                if time.monotonic() > deadline:
                    break
                iterations_run = i + 1
                local_vars["loop_index"] = i
                loop_ctx = _build_ctx()
                if until_expr and evaluate_condition(until_expr, loop_ctx):
                    met = True
                    break
                if sub_action and not dry_run:
                    resolved_sub = interpolate_value(copy.deepcopy(sub_action), loop_ctx)
                    await execute_action_fn(resolved_sub)
                if not dry_run and delay_ms > 0 and i + 1 < max_iter:
                    await asyncio.sleep(delay_ms / 1000.0)
                if dry_run and until_expr:
                    # In dry-run, don't spin all iterations if state doesn't mutate
                    break
            dur = round((time.monotonic() - t0) * 1000, 1)
            trace.append(
                {
                    "node_id": current_id,
                    "kind": "loop",
                    "status": "ok",
                    "duration_ms": dur,
                    "detail": f"Ran {iterations_run}/{max_iter} iter(s)" + (" (until met)" if met else ""),
                }
            )
            current_id = node.get("next")
            continue

        # Default: kind == "action"
        raw_action = copy.deepcopy(node.get("action") or {})
        resolved_action = interpolate_value(raw_action, ctx)
        if dry_run:
            dur = round((time.monotonic() - t0) * 1000, 1)
            trace.append(
                {
                    "node_id": current_id,
                    "kind": "action",
                    "status": "dry_run",
                    "duration_ms": dur,
                    "detail": f"Would run {resolved_action.get('type', 'none')}",
                }
            )
            current_id = node.get("next")
            continue

        try:
            res = await execute_action_fn(resolved_action)
        except Exception as exc:
            res = {"ok": False, "error": str(exc)}

        dur = round((time.monotonic() - t0) * 1000, 1)
        ok = bool(res.get("ok", True))
        if res.get("warning"):
            warnings.append(str(res["warning"]))
        local_vars["last_ok"] = ok
        if "error" in res:
            local_vars["last_error"] = res["error"]

        if ok:
            trace.append({"node_id": current_id, "kind": "action", "status": "ok", "duration_ms": dur, "detail": f"Executed {resolved_action.get('type', 'action')}"})
            current_id = node.get("next")
        else:
            err_msg = str(res.get("error") or "Action failed")
            trace.append({"node_id": current_id, "kind": "action", "status": "error", "duration_ms": dur, "detail": err_msg})
            node_policy = str(node.get("error_policy") or error_policy).lower()
            if node_policy == "continue_with_warning":
                warnings.append(f"{current_id}: {err_msg}")
                current_id = node.get("next")
            elif node_policy == "fallback_node" and node.get("fallback_node"):
                warnings.append(f"{current_id} failed → fallback")
                current_id = node.get("fallback_node")
            else:
                return {
                    "ok": False,
                    "error": err_msg,
                    "dry_run": dry_run,
                    "trace": trace,
                    "local_vars": local_vars,
                    "warnings": warnings,
                }

    total_ms = round((time.monotonic() - started) * 1000, 1)
    result: Dict[str, Any] = {
        "ok": True,
        "type": "workflow",
        "dry_run": dry_run,
        "duration_ms": total_ms,
        "steps_run": len(trace),
        "trace": trace,
        "local_vars": local_vars,
    }
    if warnings:
        result["warning"] = " | ".join(warnings)
    return result
