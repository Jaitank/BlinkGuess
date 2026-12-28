"""SQLite database management, schema initialization, validation, and seeding for Blink Guess."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SEED_FILE = DATA_DIR / "seed_data.json"

VALID_CATEGORIES = ("Entertainment", "Sports", "Study Grind")
VALID_SOURCES = ("seed", "admin", "ai")
TOPIC_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,40}$")
QUESTION_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{1,60}$")
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('Entertainment', 'Sports', 'Study Grind')),
    accent TEXT NOT NULL DEFAULT '#6366F1',
    icon TEXT NOT NULL DEFAULT '🎯',
    title_low TEXT NOT NULL,
    title_mid TEXT NOT NULL,
    title_high TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL,
    difficulty INTEGER NOT NULL CHECK(difficulty IN (1, 2, 3)),
    clue TEXT NOT NULL,
    option_0 TEXT NOT NULL,
    option_1 TEXT NOT NULL,
    option_2 TEXT NOT NULL,
    answer_index INTEGER NOT NULL CHECK(answer_index IN (0, 1, 2)),
    fun_fact TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'seed' CHECK(source IN ('seed', 'admin', 'ai')),
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_questions_topic_active
    ON questions(topic_id, is_active, difficulty);
"""


def get_db_path() -> Path:
    configured = os.environ.get("DATABASE_PATH", "").strip()
    if configured:
        return Path(configured).expanduser().resolve()
    return DATA_DIR / "blink_guess.db"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def load_seed_data() -> dict[str, Any]:
    with SEED_FILE.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or "topics" not in data or "questions" not in data:
        raise ValueError("seed_data.json must contain 'topics' and 'questions' keys.")
    return data


def _extract_options(payload: dict[str, Any]) -> list[str] | None:
    if "options" in payload and isinstance(payload["options"], list):
        raw = payload["options"]
    elif all(k in payload for k in ("option_0", "option_1", "option_2")):
        raw = [payload["option_0"], payload["option_1"], payload["option_2"]]
    else:
        return None
    if len(raw) != 3:
        return None
    return [str(item).strip() if item is not None else "" for item in raw]


def _coerce_bool_int(val: Any, default: int = 1) -> int:
    if val is None:
        return default
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, (int, float)):
        return 1 if int(val) != 0 else 0
    if isinstance(val, str):
        lowered = val.strip().lower()
        if lowered in ("1", "true", "yes", "on"):
            return 1
        if lowered in ("0", "false", "no", "off"):
            return 0
    return default


def validate_topic_payload(
    payload: Any,
    *,
    is_create: bool = True,
    forced_id: str | None = None,
) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return None, ["Topic payload must be a JSON object."]

    topic_id = (forced_id if forced_id is not None else str(payload.get("id", ""))).strip().lower()
    if is_create or forced_id is not None:
        if not TOPIC_ID_RE.match(topic_id):
            errors.append(
                "Topic 'id' must be 2–41 chars using lowercase letters, numbers, '_' or '-'."
            )

    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 60:
        errors.append("Topic 'name' is required (1–60 characters).")

    category = str(payload.get("category", "")).strip()
    if category not in VALID_CATEGORIES:
        errors.append(f"Topic 'category' must be one of: {', '.join(VALID_CATEGORIES)}.")

    accent = str(payload.get("accent", "#6366F1")).strip() or "#6366F1"
    if not HEX_COLOR_RE.match(accent):
        errors.append("Topic 'accent' must be a 6-digit hex color like '#6366F1'.")

    icon = str(payload.get("icon", "🎯")).strip() or "🎯"
    if len(icon) > 12:
        errors.append("Topic 'icon' must be short (1–12 characters/emoji).")

    title_low = str(payload.get("title_low", "")).strip()
    title_mid = str(payload.get("title_mid", "")).strip()
    title_high = str(payload.get("title_high", "")).strip()
    if not title_low or not title_mid or not title_high:
        errors.append("All persona titles ('title_low', 'title_mid', 'title_high') are required.")

    is_active = _coerce_bool_int(payload.get("is_active"), default=1)

    if errors:
        return None, errors

    return {
        "id": topic_id,
        "name": name,
        "category": category,
        "accent": accent.upper(),
        "icon": icon,
        "title_low": title_low,
        "title_mid": title_mid,
        "title_high": title_high,
        "is_active": is_active,
    }, []


def validate_question_payload(
    payload: Any,
    *,
    is_create: bool = True,
    forced_id: str | None = None,
    valid_topic_ids: set[str] | None = None,
) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return None, ["Question payload must be a JSON object."]

    raw_id = forced_id if forced_id is not None else payload.get("id")
    if raw_id is None or str(raw_id).strip() == "":
        if is_create:
            question_id = f"q_{uuid.uuid4().hex[:10]}"
        else:
            question_id = ""
            errors.append("Question 'id' is required.")
    else:
        question_id = str(raw_id).strip()
        if not QUESTION_ID_RE.match(question_id):
            errors.append(
                "Question 'id' must be 2–61 chars using letters, numbers, '_' or '-'."
            )

    topic_id = str(payload.get("topic_id", "")).strip().lower()
    if not topic_id:
        errors.append("Question 'topic_id' is required.")
    elif valid_topic_ids is not None and topic_id not in valid_topic_ids:
        errors.append(f"Unknown 'topic_id': '{topic_id}'.")

    raw_diff = payload.get("difficulty")
    try:
        difficulty = int(raw_diff)
    except (TypeError, ValueError):
        difficulty = -1
    if difficulty not in (1, 2, 3):
        errors.append("Question 'difficulty' must be 1 (Easy), 2 (Medium), or 3 (Hard).")

    clue = str(payload.get("clue", "")).strip()
    if len(clue) < 10 or len(clue) > 180:
        errors.append(f"Question 'clue' must be 10–180 characters (got {len(clue)}).")

    options = _extract_options(payload)
    if options is None:
        errors.append("Exactly 3 options are required ('options' array or option_0..2).")
        opt0 = opt1 = opt2 = ""
    else:
        opt0, opt1, opt2 = options
        if any(not o for o in options):
            errors.append("All 3 options must be non-empty.")
        elif len({o.casefold() for o in options}) != 3:
            errors.append("All 3 options must be unique.")

    raw_ans = payload.get("answer_index")
    try:
        answer_index = int(raw_ans)
    except (TypeError, ValueError):
        answer_index = -1
    if answer_index not in (0, 1, 2):
        errors.append("Question 'answer_index' must be 0, 1, or 2.")

    fun_fact = str(payload.get("fun_fact", "") or "").strip()
    if len(fun_fact) > 260:
        errors.append("Question 'fun_fact' must be 260 characters or fewer.")

    source = str(payload.get("source", "admin" if is_create else "admin")).strip().lower()
    if source not in VALID_SOURCES:
        source = "admin"

    is_active = _coerce_bool_int(payload.get("is_active"), default=1)

    if errors:
        return None, errors

    return {
        "id": question_id,
        "topic_id": topic_id,
        "difficulty": difficulty,
        "clue": clue,
        "option_0": opt0,
        "option_1": opt1,
        "option_2": opt2,
        "answer_index": answer_index,
        "fun_fact": fun_fact,
        "source": source,
        "is_active": is_active,
    }, []


def _insert_seed_records(conn: sqlite3.Connection, seed: dict[str, Any]) -> tuple[int, int]:
    now = utc_now_iso()
    topic_count = 0
    for topic in seed["topics"]:
        conn.execute(
            """
            INSERT INTO topics (
                id, name, category, accent, icon,
                title_low, title_mid, title_high, is_active, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                topic["id"],
                topic["name"],
                topic["category"],
                topic.get("accent", "#6366F1"),
                topic.get("icon", "🎯"),
                topic["title_low"],
                topic["title_mid"],
                topic["title_high"],
                _coerce_bool_int(topic.get("is_active"), 1),
                now,
            ),
        )
        topic_count += 1

    question_count = 0
    for q in seed["questions"]:
        opts = _extract_options(q)
        if not opts:
            raise ValueError(f"Seed question {q.get('id')} is missing 3 options.")
        conn.execute(
            """
            INSERT INTO questions (
                id, topic_id, difficulty, clue,
                option_0, option_1, option_2,
                answer_index, fun_fact, source, is_active, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                q["id"],
                q["topic_id"],
                int(q["difficulty"]),
                q["clue"].strip(),
                opts[0],
                opts[1],
                opts[2],
                int(q["answer_index"]),
                str(q.get("fun_fact", "") or "").strip(),
                q.get("source", "seed"),
                _coerce_bool_int(q.get("is_active"), 1),
                now,
            ),
        )
        question_count += 1

    return topic_count, question_count


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(SCHEMA_SQL)
        row = conn.execute("SELECT COUNT(*) AS cnt FROM topics").fetchone()
        if row and row["cnt"] == 0:
            seed = load_seed_data()
            _insert_seed_records(conn, seed)
        conn.commit()


def reset_to_seed() -> dict[str, int]:
    seed = load_seed_data()
    with get_connection() as conn:
        conn.execute("DELETE FROM questions")
        conn.execute("DELETE FROM topics")
        topic_count, question_count = _insert_seed_records(conn, seed)
        conn.commit()
    return {"topics": topic_count, "questions": question_count}


def serialize_topic(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["is_active"] = int(data.get("is_active", 1))
    return data


def serialize_question(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "topic_id": row["topic_id"],
        "difficulty": int(row["difficulty"]),
        "clue": row["clue"],
        "option_0": row["option_0"],
        "option_1": row["option_1"],
        "option_2": row["option_2"],
        "options": [row["option_0"], row["option_1"], row["option_2"]],
        "answer_index": int(row["answer_index"]),
        "fun_fact": row["fun_fact"] or "",
        "source": row["source"],
        "is_active": int(row["is_active"]),
        "updated_at": row["updated_at"],
    }
