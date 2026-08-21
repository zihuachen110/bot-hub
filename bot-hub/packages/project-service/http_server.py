"""项目管理系统（独立站点 + SQLite API）。默认 127.0.0.1:3781。"""
from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mcp_server import handle_rpc
from store import (
    create_contract,
    create_project,
    delete_contract,
    delete_project,
    get_contract,
    get_project,
    list_contracts,
    list_projects,
    update_contract,
    update_project,
)

HOST = os.environ.get("BOT_HUB_PROJECT_HOST", "127.0.0.1")
PORT = int(os.environ.get("BOT_HUB_PROJECT_PORT", "3781"))
# 嵌入助手指向的 Bot Hub 地址（由 Hub 启动时注入，避免写死 3780）
HUB_ENDPOINT = (
    os.environ.get("BOT_HUB_HTTP")
    or os.environ.get("BOT_HUB_PUBLIC_URL")
    or "http://127.0.0.1:3780"
).rstrip("/")
WEB_DIR = Path(__file__).resolve().parent / "web"
MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".png": "image/png",
}


def _cors(handler: BaseHTTPRequestHandler) -> None:
    origin = handler.headers.get("Origin") or "*"
    handler.send_header("Access-Control-Allow-Origin", origin)
    handler.send_header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS")
    handler.send_header(
        "Access-Control-Allow-Headers",
        "Content-Type, Accept, mcp-session-id, mcp-protocol-version",
    )
    handler.send_header("Access-Control-Expose-Headers", "mcp-session-id")
    handler.send_header("Vary", "Origin")


def _json(handler: BaseHTTPRequestHandler, status: int, body, extra_headers=None) -> None:
    raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(raw)))
    handler.send_header("Cache-Control", "no-store")
    if extra_headers:
        for k, v in extra_headers.items():
            handler.send_header(k, v)
    _cors(handler)
    handler.end_headers()
    handler.wfile.write(raw)


def _read_json(handler: BaseHTTPRequestHandler):
    length = int(handler.headers.get("Content-Length") or 0)
    if length <= 0:
        return {}
    raw = handler.rfile.read(length).decode("utf-8") or "{}"
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as err:
        raise ValueError(f"JSON 无效: {err}") from err
    return data if isinstance(data, dict) else {}


def _serve_file(handler: BaseHTTPRequestHandler, file: Path) -> None:
    data = file.read_bytes()
    if file.name == "index.html":
        text = data.decode("utf-8").replace("__BOT_HUB_ENDPOINT__", HUB_ENDPOINT)
        data = text.encode("utf-8")
    ctype = MIME.get(file.suffix.lower(), "application/octet-stream")
    handler.send_response(200)
    handler.send_header("Content-Type", ctype)
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "no-store")
    _cors(handler)
    handler.end_headers()
    handler.wfile.write(data)


def _try_static(handler: BaseHTTPRequestHandler, path: str) -> bool:
    rel = "index.html" if path in ("/", "/index.html") else path.lstrip("/")
    if not rel or ".." in Path(rel).parts:
        return False
    file = (WEB_DIR / rel).resolve()
    try:
        file.relative_to(WEB_DIR.resolve())
    except ValueError:
        return False
    if file.is_file():
        _serve_file(handler, file)
        return True
    return False


def _handle_mcp(handler: BaseHTTPRequestHandler, method: str) -> bool:
    path = unquote(urlparse(handler.path).path)
    if path != "/mcp":
        return False
    if method == "GET":
        handler.send_response(405)
        handler.send_header("Allow", "POST, DELETE, OPTIONS")
        _cors(handler)
        handler.end_headers()
        return True
    if method == "DELETE":
        handler.send_response(200)
        _cors(handler)
        handler.end_headers()
        return True
    if method != "POST":
        return False
    try:
        body = _read_json(handler)
    except ValueError as err:
        _json(handler, 400, {"jsonrpc": "2.0", "error": {"code": -32700, "message": str(err)}})
        return True
    if isinstance(body, list):
        replies = [handle_rpc(item) for item in body if isinstance(item, dict)]
        replies = [r for r in replies if r]
        if not replies:
            handler.send_response(202)
            _cors(handler)
            handler.end_headers()
            return True
        _json(handler, 200, replies, extra_headers={"mcp-session-id": "project"})
        return True
    out = handle_rpc(body if isinstance(body, dict) else {})
    if out is None:
        handler.send_response(202)
        _cors(handler)
        handler.end_headers()
        return True
    _json(handler, 200, out, extra_headers={"mcp-session-id": "project"})
    return True


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[project-http] " + (fmt % args) + "\n")

    def do_OPTIONS(self):
        self.send_response(204)
        _cors(self)
        self.end_headers()

    def do_GET(self):
        if _handle_mcp(self, "GET"):
            return
        path = unquote(urlparse(self.path).path)
        if path == "/health":
            return _json(self, 200, {"ok": True, "service": "project-service", "mcp": "/mcp"})
        if path == "/projects":
            return _json(self, 200, {"projects": list_projects()})
        if path.startswith("/projects/"):
            pid = path[len("/projects/") :].strip("/")
            hit = get_project(pid)
            if not hit:
                return _json(self, 404, {"error": f"项目不存在: {pid}"})
            return _json(self, 200, hit)
        if path == "/contracts":
            return _json(self, 200, {"contracts": list_contracts()})
        if path.startswith("/contracts/"):
            cid = path[len("/contracts/") :].strip("/")
            hit = get_contract(cid)
            if not hit:
                return _json(self, 404, {"error": f"合同不存在: {cid}"})
            return _json(self, 200, hit)
        if _try_static(self, path):
            return
        return _json(self, 404, {"error": "Not Found", "path": path})

    def do_POST(self):
        if _handle_mcp(self, "POST"):
            return
        path = unquote(urlparse(self.path).path)
        if path == "/projects":
            try:
                body = _read_json(self)
                project = create_project(
                    name=body.get("name") or "",
                    owner=body.get("owner"),
                    project_id=body.get("id") or body.get("projectId"),
                    progress=body.get("progress"),
                    risk=body.get("risk"),
                    tasks=body.get("tasks"),
                )
                return _json(self, 201, {"project": project})
            except ValueError as err:
                return _json(self, 400, {"error": str(err)})
            except Exception as err:  # noqa: BLE001
                return _json(self, 500, {"error": str(err)})
        if path == "/contracts":
            try:
                body = _read_json(self)
                contract = create_contract(
                    name=body.get("name") or "",
                    owner=body.get("owner"),
                    contract_id=body.get("id") or body.get("contractId"),
                    project_id=body.get("projectId") or body.get("project_id"),
                    amount=body.get("amount"),
                    status=body.get("status"),
                    party=body.get("party"),
                    start_date=body.get("startDate") or body.get("start_date"),
                    end_date=body.get("endDate") or body.get("end_date"),
                )
                return _json(self, 201, {"contract": contract})
            except ValueError as err:
                return _json(self, 400, {"error": str(err)})
            except Exception as err:  # noqa: BLE001
                return _json(self, 500, {"error": str(err)})
        return _json(self, 404, {"error": "Not Found", "path": path})

    def do_PUT(self):
        path = unquote(urlparse(self.path).path)
        if path.startswith("/projects/"):
            pid = path[len("/projects/") :].strip("/")
            try:
                body = _read_json(self)
                project, fields = update_project(
                    project_id=pid,
                    name=body.get("name"),
                    owner=body.get("owner"),
                    progress=body.get("progress"),
                    risk=body.get("risk"),
                    tasks=body.get("tasks"),
                )
                return _json(self, 200, {"project": project, "fields": fields})
            except LookupError:
                return _json(self, 404, {"error": f"项目不存在: {pid}"})
            except ValueError as err:
                return _json(self, 400, {"error": str(err)})
            except Exception as err:  # noqa: BLE001
                return _json(self, 500, {"error": str(err)})
        if path.startswith("/contracts/"):
            cid = path[len("/contracts/") :].strip("/")
            try:
                body = _read_json(self)
                contract, fields = update_contract(
                    contract_id=cid,
                    name=body.get("name"),
                    owner=body.get("owner"),
                    project_id=body.get("projectId") if "projectId" in body else body.get("project_id"),
                    amount=body.get("amount"),
                    status=body.get("status"),
                    party=body.get("party"),
                    start_date=body.get("startDate") if "startDate" in body else body.get("start_date"),
                    end_date=body.get("endDate") if "endDate" in body else body.get("end_date"),
                )
                return _json(self, 200, {"contract": contract, "fields": fields})
            except LookupError:
                return _json(self, 404, {"error": f"合同不存在: {cid}"})
            except ValueError as err:
                return _json(self, 400, {"error": str(err)})
            except Exception as err:  # noqa: BLE001
                return _json(self, 500, {"error": str(err)})
        return _json(self, 404, {"error": "Not Found", "path": path})

    def do_DELETE(self):
        if _handle_mcp(self, "DELETE"):
            return
        path = unquote(urlparse(self.path).path)
        if path.startswith("/projects/"):
            pid = path[len("/projects/") :].strip("/")
            try:
                hit = delete_project(project_id=pid)
                return _json(self, 200, {"ok": True, "project": hit})
            except LookupError:
                return _json(self, 404, {"error": f"项目不存在: {pid}"})
            except Exception as err:  # noqa: BLE001
                return _json(self, 500, {"error": str(err)})
        if path.startswith("/contracts/"):
            cid = path[len("/contracts/") :].strip("/")
            try:
                hit = delete_contract(contract_id=cid)
                return _json(self, 200, {"ok": True, "contract": hit})
            except LookupError:
                return _json(self, 404, {"error": f"合同不存在: {cid}"})
            except Exception as err:  # noqa: BLE001
                return _json(self, 500, {"error": str(err)})
        return _json(self, 404, {"error": "Not Found", "path": path})


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    sys.stderr.write(f"project-service http://{HOST}:{PORT}\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
