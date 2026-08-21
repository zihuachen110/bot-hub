"""项目管理 SQLite 持久化。"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFAULT_DB = ROOT / "data" / "projects.db"
SEED_FILE = ROOT.parent / "plugins" / "data" / "projects.json"
CONTRACT_SEED_FILE = ROOT.parent / "plugins" / "data" / "contracts.json"

CONTRACT_STATUSES = ("draft", "active", "done", "terminated")
CONTRACT_STATUS_LABELS = {
    "draft": "草稿",
    "active": "执行中",
    "done": "已完成",
    "terminated": "已终止",
}

_lock = threading.Lock()
_local = threading.local()


def db_path() -> Path:
    raw = os.environ.get("BOT_HUB_PROJECT_DB", "").strip()
    return Path(raw) if raw else DEFAULT_DB


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def get_conn() -> sqlite3.Connection:
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = _connect()
        _local.conn = conn
        init_schema(conn)
        seed_if_empty(conn)
        seed_contracts_if_empty(conn)
    return conn


def init_schema(conn: sqlite3.Connection | None = None) -> None:
    c = conn or get_conn()
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          progress TEXT,
          risk INTEGER DEFAULT 0,
          tasks_json TEXT,
          owner TEXT,
          created_at TEXT,
          updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS contracts (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          project_id TEXT,
          amount REAL DEFAULT 0,
          status TEXT DEFAULT 'draft',
          party TEXT,
          owner TEXT,
          start_date TEXT,
          end_date TEXT,
          created_at TEXT,
          updated_at TEXT
        );
        """
    )
    c.commit()


def _tasks(raw) -> dict:
    base = {"todo": 0, "doing": 0, "done": 0, "overdue": 0}
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            raw = {}
    if not isinstance(raw, dict):
        raw = {}
    for k in base:
        try:
            base[k] = int(raw.get(k, 0) or 0)
        except (TypeError, ValueError):
            base[k] = 0
    return base


def row_to_project(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "progress": row["progress"] or "0%",
        "risk": int(row["risk"] or 0),
        "tasks": _tasks(row["tasks_json"]),
        "owner": row["owner"] or "-",
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def seed_if_empty(conn: sqlite3.Connection | None = None) -> None:
    c = conn or get_conn()
    count = c.execute("SELECT COUNT(*) AS n FROM projects").fetchone()["n"]
    if count:
        return
    if not SEED_FILE.exists():
        return
    try:
        items = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return
    now = now_iso()
    for item in items:
        if not item.get("id"):
            continue
        c.execute(
            """
            INSERT OR IGNORE INTO projects
            (id, name, progress, risk, tasks_json, owner, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(item["id"]),
                item.get("name") or str(item["id"]),
                item.get("progress") or "0%",
                int(item.get("risk") or 0),
                json.dumps(_tasks(item.get("tasks")), ensure_ascii=False),
                item.get("owner") or "演示负责人",
                item.get("createdAt") or now,
                item.get("updatedAt") or now,
            ),
        )
    c.commit()


def list_projects() -> list[dict]:
    with _lock:
        rows = get_conn().execute("SELECT * FROM projects ORDER BY updated_at DESC, id").fetchall()
    return [row_to_project(r) for r in rows]


def get_project(project_id: str | None) -> dict | None:
    pid = str(project_id or "").strip()
    if not pid:
        return None
    with _lock:
        row = get_conn().execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
    return row_to_project(row) if row else None


def find_by_name(name: str | None) -> dict | None:
    n = str(name or "").strip()
    if not n:
        return None
    items = list_projects()
    exact = next((p for p in items if p["name"] == n), None)
    if exact:
        return exact
    return next((p for p in items if n in p["name"] or p["name"] in n), None)


def resolve_target(project_id: str | None = None, project_name: str | None = None) -> dict | None:
    if project_id:
        hit = get_project(project_id)
        if hit:
            return hit
    if project_name:
        return find_by_name(project_name)
    if project_id:
        return find_by_name(project_id)
    return None


def next_id(preferred: str | None = None) -> str:
    raw = str(preferred or "").strip()
    if raw and not get_project(raw):
        return raw
    existing = {p["id"] for p in list_projects()}
    n = 1000
    while str(n) in existing:
        n += 1
    return str(n)


def _upsert(project: dict) -> dict:
    payload = {
        "id": str(project["id"]),
        "name": project["name"],
        "progress": project.get("progress") or "0%",
        "risk": int(project.get("risk") or 0),
        "tasks": _tasks(project.get("tasks")),
        "owner": project.get("owner") or "演示负责人",
        "createdAt": project.get("createdAt") or now_iso(),
        "updatedAt": now_iso(),
    }
    with _lock:
        conn = get_conn()
        conn.execute(
            """
            INSERT INTO projects (id, name, progress, risk, tasks_json, owner, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name,
              progress=excluded.progress,
              risk=excluded.risk,
              tasks_json=excluded.tasks_json,
              owner=excluded.owner,
              updated_at=excluded.updated_at
            """,
            (
                payload["id"],
                payload["name"],
                payload["progress"],
                payload["risk"],
                json.dumps(payload["tasks"], ensure_ascii=False),
                payload["owner"],
                payload["createdAt"],
                payload["updatedAt"],
            ),
        )
        conn.commit()
    return get_project(payload["id"])


def create_project(
    *,
    name: str,
    owner: str | None = None,
    project_id: str | None = None,
    progress: str | None = None,
    risk=None,
    tasks=None,
) -> dict:
    trimmed = str(name or "").strip()
    if not trimmed or trimmed == "未命名项目":
        raise ValueError("创建失败：未识别到项目名称。请说「创建一个叫支付网关的项目」。")
    pid = next_id(project_id)
    now = now_iso()
    return _upsert(
        {
            "id": pid,
            "name": trimmed,
            "progress": progress or "0%",
            "risk": 0 if risk is None else risk,
            "tasks": tasks,
            "owner": (owner and str(owner).strip()) or "演示负责人",
            "createdAt": now,
            "updatedAt": now,
        }
    )


def update_project(
    *,
    project_id: str | None = None,
    project_name: str | None = None,
    name: str | None = None,
    owner: str | None = None,
    progress: str | None = None,
    risk=None,
    tasks=None,
) -> tuple[dict, list[str]]:
    hit = resolve_target(project_id, project_name)
    if not hit:
        raise LookupError("not_found")
    patch: dict = {}
    if name and str(name).strip():
        patch["name"] = str(name).strip()
    if owner and str(owner).strip():
        patch["owner"] = str(owner).strip()
    if progress is not None and str(progress).strip():
        raw = str(progress).strip()
        patch["progress"] = raw if raw.endswith("%") else f"{raw}%"
    if risk is not None and risk != "":
        patch["risk"] = int(risk)
    if tasks is not None:
        patch["tasks"] = _tasks(tasks)
    if not patch:
        raise ValueError(f"未识别到要修改的字段。当前：\n{format_snapshot(hit)}")
    next_project = _upsert({**hit, **patch})
    return next_project, list(patch.keys())


def delete_project(*, project_id: str | None = None, project_name: str | None = None) -> dict:
    hit = resolve_target(project_id, project_name)
    if not hit:
        raise LookupError("not_found")
    with _lock:
        conn = get_conn()
        conn.execute("DELETE FROM projects WHERE id = ?", (hit["id"],))
        conn.commit()
    return hit


def catalog_hint() -> str:
    return "、".join(f"{p['name']}(ID={p['id']})" for p in list_projects()[:10])


def format_snapshot(hit: dict) -> str:
    tasks = hit.get("tasks") or {}
    lines = [
        f"项目：{hit.get('name')}（ID={hit.get('id')}）",
        f"进度：{hit.get('progress') or '0%'}",
        f"风险：{hit.get('risk') or 0} 项",
        (
            f"任务：未开始 {tasks.get('todo', 0)} / 进行中 {tasks.get('doing', 0)} "
            f"/ 已完成 {tasks.get('done', 0)} / 逾期 {tasks.get('overdue', 0)}"
        ),
        f"负责人：{hit.get('owner') or '-'}",
    ]
    if hit.get("createdAt"):
        lines.append(f"创建时间：{hit['createdAt']}")
    if hit.get("updatedAt"):
        lines.append(f"更新时间：{hit['updatedAt']}")
    lines.append("来源：Python SQLite 持久化")
    return "\n".join(lines)


def format_list() -> str:
    items = list_projects()
    if not items:
        return "当前没有项目。"
    lines = [
        f"- {p['name']}（ID={p['id']}，进度 {p.get('progress') or '0%'}，负责人 {p.get('owner') or '-'}）"
        for p in items
    ]
    return f"当前项目 {len(items)} 个：\n" + "\n".join(lines)


def not_found_text(project_id=None, project_name=None) -> str:
    hint = catalog_hint() or "暂无"
    return f"未找到项目（ID={project_id or '-'}，名称={project_name or '-'}）。当前可见：{hint}。"


def _norm_status(raw) -> str:
    value = str(raw or "draft").strip().lower()
    aliases = {
        "草稿": "draft",
        "执行中": "active",
        "进行中": "active",
        "已完成": "done",
        "完成": "done",
        "已终止": "terminated",
        "终止": "terminated",
    }
    value = aliases.get(value, value)
    return value if value in CONTRACT_STATUSES else "draft"


def _amount(raw) -> float:
    try:
        return max(0.0, float(raw or 0))
    except (TypeError, ValueError):
        return 0.0


def row_to_contract(row: sqlite3.Row) -> dict:
    status = _norm_status(row["status"])
    return {
        "id": row["id"],
        "name": row["name"],
        "projectId": row["project_id"] or "",
        "amount": _amount(row["amount"]),
        "status": status,
        "statusLabel": CONTRACT_STATUS_LABELS.get(status, status),
        "party": row["party"] or "",
        "owner": row["owner"] or "-",
        "startDate": row["start_date"] or "",
        "endDate": row["end_date"] or "",
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def seed_contracts_if_empty(conn: sqlite3.Connection | None = None) -> None:
    c = conn or get_conn()
    count = c.execute("SELECT COUNT(*) AS n FROM contracts").fetchone()["n"]
    if count:
        return
    items = []
    if CONTRACT_SEED_FILE.exists():
        try:
            items = json.loads(CONTRACT_SEED_FILE.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            items = []
    if not items:
        items = [
            {
                "id": "HT-2024-001",
                "name": "电商平台开发合同",
                "projectId": "88",
                "amount": 860000,
                "status": "active",
                "party": "华东零售科技有限公司",
                "owner": "张敏",
                "startDate": "2024-03-01",
                "endDate": "2025-02-28",
            },
            {
                "id": "HT-2024-002",
                "name": "周末运维服务合同",
                "projectId": "weekend",
                "amount": 120000,
                "status": "draft",
                "party": "迅达运维服务部",
                "owner": "测试同学",
                "startDate": "2024-06-01",
                "endDate": "2024-12-31",
            },
            {
                "id": "HT-2023-018",
                "name": "年度技术支持合同",
                "projectId": "",
                "amount": 350000,
                "status": "done",
                "party": "云启信息技术有限公司",
                "owner": "演示负责人",
                "startDate": "2023-01-01",
                "endDate": "2023-12-31",
            },
        ]
    now = now_iso()
    for item in items:
        if not item.get("id"):
            continue
        c.execute(
            """
            INSERT OR IGNORE INTO contracts
            (id, name, project_id, amount, status, party, owner, start_date, end_date, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(item["id"]),
                item.get("name") or str(item["id"]),
                item.get("projectId") or item.get("project_id") or "",
                _amount(item.get("amount")),
                _norm_status(item.get("status")),
                item.get("party") or "",
                item.get("owner") or "演示负责人",
                item.get("startDate") or item.get("start_date") or "",
                item.get("endDate") or item.get("end_date") or "",
                item.get("createdAt") or now,
                item.get("updatedAt") or now,
            ),
        )
    c.commit()


def list_contracts() -> list[dict]:
    with _lock:
        rows = get_conn().execute("SELECT * FROM contracts ORDER BY updated_at DESC, id").fetchall()
    return [row_to_contract(r) for r in rows]


def get_contract(contract_id: str | None) -> dict | None:
    cid = str(contract_id or "").strip()
    if not cid:
        return None
    with _lock:
        row = get_conn().execute("SELECT * FROM contracts WHERE id = ?", (cid,)).fetchone()
    return row_to_contract(row) if row else None


def next_contract_id(preferred: str | None = None) -> str:
    raw = str(preferred or "").strip()
    if raw and not get_contract(raw):
        return raw
    existing = {c["id"] for c in list_contracts()}
    year = datetime.now(timezone.utc).year
    n = 1
    while True:
        candidate = f"HT-{year}-{n:03d}"
        if candidate not in existing:
            return candidate
        n += 1


def _upsert_contract(contract: dict) -> dict:
    payload = {
        "id": str(contract["id"]),
        "name": contract["name"],
        "projectId": str(contract.get("projectId") or "").strip(),
        "amount": _amount(contract.get("amount")),
        "status": _norm_status(contract.get("status")),
        "party": str(contract.get("party") or "").strip(),
        "owner": contract.get("owner") or "演示负责人",
        "startDate": str(contract.get("startDate") or "").strip(),
        "endDate": str(contract.get("endDate") or "").strip(),
        "createdAt": contract.get("createdAt") or now_iso(),
        "updatedAt": now_iso(),
    }
    with _lock:
        conn = get_conn()
        conn.execute(
            """
            INSERT INTO contracts
            (id, name, project_id, amount, status, party, owner, start_date, end_date, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name=excluded.name,
              project_id=excluded.project_id,
              amount=excluded.amount,
              status=excluded.status,
              party=excluded.party,
              owner=excluded.owner,
              start_date=excluded.start_date,
              end_date=excluded.end_date,
              updated_at=excluded.updated_at
            """,
            (
                payload["id"],
                payload["name"],
                payload["projectId"],
                payload["amount"],
                payload["status"],
                payload["party"],
                payload["owner"],
                payload["startDate"],
                payload["endDate"],
                payload["createdAt"],
                payload["updatedAt"],
            ),
        )
        conn.commit()
    return get_contract(payload["id"])


def create_contract(
    *,
    name: str,
    owner: str | None = None,
    contract_id: str | None = None,
    project_id: str | None = None,
    amount=None,
    status: str | None = None,
    party: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict:
    trimmed = str(name or "").strip()
    if not trimmed:
        raise ValueError("创建失败：请填写合同名称。")
    cid = next_contract_id(contract_id)
    now = now_iso()
    return _upsert_contract(
        {
            "id": cid,
            "name": trimmed,
            "projectId": project_id,
            "amount": amount,
            "status": status or "draft",
            "party": party,
            "owner": (owner and str(owner).strip()) or "演示负责人",
            "startDate": start_date,
            "endDate": end_date,
            "createdAt": now,
            "updatedAt": now,
        }
    )


def update_contract(
    *,
    contract_id: str,
    name: str | None = None,
    owner: str | None = None,
    project_id: str | None = None,
    amount=None,
    status: str | None = None,
    party: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> tuple[dict, list[str]]:
    hit = get_contract(contract_id)
    if not hit:
        raise LookupError("not_found")
    patch: dict = {}
    if name is not None and str(name).strip():
        patch["name"] = str(name).strip()
    if owner is not None and str(owner).strip():
        patch["owner"] = str(owner).strip()
    if project_id is not None:
        patch["projectId"] = str(project_id).strip()
    if amount is not None and amount != "":
        patch["amount"] = _amount(amount)
    if status is not None and str(status).strip():
        patch["status"] = _norm_status(status)
    if party is not None:
        patch["party"] = str(party).strip()
    if start_date is not None:
        patch["startDate"] = str(start_date).strip()
    if end_date is not None:
        patch["endDate"] = str(end_date).strip()
    if not patch:
        raise ValueError("未识别到要修改的字段。")
    next_contract = _upsert_contract({**hit, **patch})
    return next_contract, list(patch.keys())


def delete_contract(*, contract_id: str | None = None) -> dict:
    hit = get_contract(contract_id)
    if not hit:
        raise LookupError("not_found")
    with _lock:
        conn = get_conn()
        conn.execute("DELETE FROM contracts WHERE id = ?", (hit["id"],))
        conn.commit()
    return hit
