"""项目管理 MCP Server（stdio + SQLite 持久化）。"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from store import (
    catalog_hint,
    create_project,
    delete_project,
    format_list,
    format_snapshot,
    list_projects,
    not_found_text,
    resolve_target,
    update_project,
)

PROTOCOL = "2024-11-05"
SKILLS_DIR = Path(__file__).resolve().parent / "skills"

TOOLS = [
    {
        "name": "get_project_snapshot",
        "description": "查询单个项目快照（按 ID 或名称；SQLite 持久化）",
        "inputSchema": {
            "type": "object",
            "properties": {
                "projectId": {"type": "string", "description": "项目 ID，例如 88、weekend、1000"},
                "projectName": {"type": "string", "description": "项目名称，可模糊匹配"},
            },
        },
    },
    {
        "name": "list_projects",
        "description": "列出当前全部项目（SQLite 持久化，含新建/修改后的数据）",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "create_project",
        "description": "创建项目并写入 SQLite，随后可查询/修改/删除，重启后仍在",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "项目名称，例如「支付网关」"},
                "owner": {"type": "string", "description": "负责人"},
                "projectId": {"type": "string", "description": "可选自定义 ID"},
                "progress": {"type": "string", "description": "初始进度，默认 0%"},
                "risk": {"type": "number", "description": "风险项数量，默认 0"},
            },
            "required": ["name"],
        },
    },
    {
        "name": "update_project",
        "description": "更新项目名称、进度、负责人或风险（写入 SQLite）",
        "inputSchema": {
            "type": "object",
            "properties": {
                "projectId": {"type": "string", "description": "要更新的项目 ID"},
                "projectName": {"type": "string", "description": "要更新的项目当前名称"},
                "name": {"type": "string", "description": "新名称"},
                "owner": {"type": "string", "description": "新负责人"},
                "progress": {"type": "string", "description": "新进度，例如 30%"},
                "risk": {"type": "number", "description": "新风险项数量"},
            },
        },
    },
    {
        "name": "delete_project",
        "description": "删除项目（从 SQLite 删除，重启后不会恢复）",
        "inputSchema": {
            "type": "object",
            "properties": {
                "projectId": {"type": "string", "description": "要删除的项目 ID"},
                "projectName": {"type": "string", "description": "要删除的项目名称"},
            },
        },
    },
]


def list_skill_resources() -> list:
    items = []
    if not SKILLS_DIR.is_dir():
        return items
    for folder in sorted(p for p in SKILLS_DIR.iterdir() if p.is_dir()):
        md = folder / "SKILL.md"
        if not md.is_file():
            continue
        raw = md.read_text(encoding="utf-8")
        desc = ""
        for line in raw.splitlines():
            if line.startswith("description:"):
                desc = line.split(":", 1)[1].strip()
                break
        items.append(
            {
                "uri": f"skill://{folder.name}",
                "name": folder.name,
                "description": desc or f"Skill {folder.name}",
                "mimeType": "text/markdown",
            }
        )
    return items


def read_skill_resource(uri: str) -> dict:
    name = uri.replace("skill://", "", 1).strip()
    md = SKILLS_DIR / name / "SKILL.md"
    if not md.is_file():
        raise FileNotFoundError(uri)
    return {
        "uri": uri,
        "mimeType": "text/markdown",
        "text": md.read_text(encoding="utf-8"),
    }


def _reconfigure() -> None:
    for stream in (sys.stdin, sys.stdout):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")


def rpc_result(req_id, payload: dict) -> dict:
    return {"jsonrpc": "2.0", "id": req_id, "result": payload}


def rpc_error(req_id, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


def rpc_text(req_id, text: str, is_error: bool = False) -> dict:
    return rpc_result(
        req_id,
        {
            "content": [{"type": "text", "text": text}],
            "isError": is_error,
        },
    )


def send(msg: dict) -> None:
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def call_tool(name: str, args: dict) -> tuple[str, bool]:
    args = args or {}
    if name == "list_projects":
        return format_list(), False

    if name == "get_project_snapshot":
        hit = resolve_target(args.get("projectId"), args.get("projectName"))
        if not hit:
            return not_found_text(args.get("projectId"), args.get("projectName")), True
        return format_snapshot(hit), False

    if name == "create_project":
        project = create_project(
            name=args.get("name") or "",
            owner=args.get("owner"),
            project_id=args.get("projectId"),
            progress=args.get("progress"),
            risk=args.get("risk"),
        )
        text = "\n".join(
            [
                "项目创建成功",
                format_snapshot(project),
                "",
                f"可接着更新/查询/删除，ID={project['id']}",
            ]
        )
        return text, False

    if name == "update_project":
        project, fields = update_project(
            project_id=args.get("projectId"),
            project_name=args.get("projectName"),
            name=args.get("name"),
            owner=args.get("owner"),
            progress=args.get("progress"),
            risk=args.get("risk"),
        )
        text = "\n".join(
            [
                "项目更新成功",
                f"变更字段：{'、'.join(fields)}",
                format_snapshot(project),
            ]
        )
        return text, False

    if name == "delete_project":
        hit = delete_project(project_id=args.get("projectId"), project_name=args.get("projectName"))
        remain = catalog_hint() or "暂无"
        return f"项目已删除：{hit['name']}（ID={hit['id']}）。当前剩余：{remain}。", False

    raise ValueError(f"未知工具: {name}")


def handle_rpc(msg: dict) -> dict | None:
    """处理一条 JSON-RPC。通知（无 id）返回 None。"""
    method = msg.get("method")
    req_id = msg.get("id")
    if method is None:
        return None
    if req_id is None:
        return None

    if method == "initialize":
        requested = (msg.get("params") or {}).get("protocolVersion") or PROTOCOL
        return rpc_result(
            req_id,
            {
                "protocolVersion": requested,
                "capabilities": {
                    "tools": {"listChanged": False},
                    "resources": {"listChanged": False},
                },
                "serverInfo": {"name": "bot-hub-project-mcp", "version": "1.0.0"},
            },
        )

    if method == "ping":
        return rpc_result(req_id, {})

    if method == "tools/list":
        return rpc_result(req_id, {"tools": TOOLS})

    if method == "resources/list":
        return rpc_result(req_id, {"resources": list_skill_resources()})

    if method == "resources/read":
        uri = ((msg.get("params") or {}).get("uri")) or ""
        try:
            return rpc_result(req_id, {"contents": [read_skill_resource(uri)]})
        except FileNotFoundError:
            return rpc_error(req_id, -32002, f"Resource not found: {uri}")

    if method == "tools/call":
        params = msg.get("params") or {}
        name = params.get("name")
        args = params.get("arguments") or {}
        try:
            text, is_error = call_tool(name, args)
            return rpc_text(req_id, text, is_error)
        except LookupError:
            return rpc_text(
                req_id,
                not_found_text(args.get("projectId"), args.get("projectName")),
                True,
            )
        except ValueError as err:
            return rpc_text(req_id, str(err), True)
        except Exception as err:  # noqa: BLE001
            return rpc_text(req_id, f"工具失败: {err}", True)

    return rpc_error(req_id, -32601, f"Method not found: {method}")


def handle(msg: dict) -> None:
    out = handle_rpc(msg)
    if out:
        send(out)


def main() -> None:
    _reconfigure()
    list_projects()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(msg, dict):
            handle(msg)


if __name__ == "__main__":
    main()
