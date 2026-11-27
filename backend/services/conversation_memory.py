import json
import os
import sqlite3
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from backend.utils.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)


class ConversationMemory:
    """
    SQLite-backed persistent conversation memory.
    Manages multi-session chat histories, message storage, and thread persistence.
    """

    def __init__(self, db_path: Optional[str] = None):
        self.db_path = db_path or settings.SQLITE_DB_PATH
        self._init_db()

    def _get_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_db(self) -> None:
        """Initializes SQLite schema for conversations and messages."""
        try:
            with self._get_connection() as conn:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS conversations (
                        id TEXT PRIMARY KEY,
                        title TEXT NOT NULL,
                        mode TEXT NOT NULL DEFAULT 'auto',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS messages (
                        id TEXT PRIMARY KEY,
                        conversation_id TEXT NOT NULL,
                        role TEXT NOT NULL,
                        content TEXT NOT NULL,
                        mode TEXT,
                        citations_json TEXT,
                        agent_steps_json TEXT,
                        timestamp TEXT NOT NULL,
                        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
                    """
                )
                conn.commit()
            logger.info("conversation_memory_db_initialized", path=self.db_path)
        except Exception as e:
            logger.error("failed_to_init_conversation_db", error=str(e))

    def create_conversation(self, title: str = "New Chat", mode: str = "auto") -> Dict[str, Any]:
        """Creates a new conversation session."""
        conv_id = f"conv-{uuid.uuid4().hex[:12]}"
        now = datetime.utcnow().isoformat()
        with self._get_connection() as conn:
            conn.execute(
                "INSERT INTO conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (conv_id, title, mode, now, now),
            )
            conn.commit()

        return {
            "id": conv_id,
            "title": title,
            "mode": mode,
            "message_count": 0,
            "created_at": now,
            "updated_at": now,
        }

    def list_conversations(self) -> List[Dict[str, Any]]:
        """Lists all conversation sessions ordered by most recently updated."""
        with self._get_connection() as conn:
            cursor = conn.execute(
                """
                SELECT c.id, c.title, c.mode, c.created_at, c.updated_at,
                       COUNT(m.id) as message_count
                FROM conversations c
                LEFT JOIN messages m ON c.id = m.conversation_id
                GROUP BY c.id
                ORDER BY c.updated_at DESC
                """
            )
            rows = cursor.fetchall()
            return [
                {
                    "id": r["id"],
                    "title": r["title"],
                    "mode": r["mode"],
                    "message_count": r["message_count"],
                    "created_at": r["created_at"],
                    "updated_at": r["updated_at"],
                }
                for r in rows
            ]

    def get_conversation(self, conv_id: str) -> Optional[Dict[str, Any]]:
        """Retrieves a conversation and all its messages."""
        with self._get_connection() as conn:
            c_row = conn.execute(
                "SELECT * FROM conversations WHERE id = ?", (conv_id,)
            ).fetchone()
            if not c_row:
                return None

            m_rows = conn.execute(
                "SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC",
                (conv_id,),
            ).fetchall()

            messages = []
            for r in m_rows:
                citations = []
                if r["citations_json"]:
                    try:
                        citations = json.loads(r["citations_json"])
                    except Exception:
                        citations = []

                agent_steps = []
                if r["agent_steps_json"]:
                    try:
                        agent_steps = json.loads(r["agent_steps_json"])
                    except Exception:
                        agent_steps = []

                messages.append(
                    {
                        "id": r["id"],
                        "role": r["role"],
                        "content": r["content"],
                        "mode": r["mode"],
                        "citations": citations,
                        "agent_steps": agent_steps,
                        "timestamp": r["timestamp"],
                    }
                )

            return {
                "id": c_row["id"],
                "title": c_row["title"],
                "mode": c_row["mode"],
                "messages": messages,
                "created_at": c_row["created_at"],
                "updated_at": c_row["updated_at"],
            }

    def rename_conversation(self, conv_id: str, new_title: str) -> bool:
        """Renames an existing conversation."""
        now = datetime.utcnow().isoformat()
        with self._get_connection() as conn:
            cursor = conn.execute(
                "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                (new_title.strip() or "Untitled Chat", now, conv_id),
            )
            conn.commit()
            return cursor.rowcount > 0

    def delete_conversation(self, conv_id: str) -> bool:
        """Deletes a conversation and cascades to its messages."""
        with self._get_connection() as conn:
            cursor = conn.execute("DELETE FROM conversations WHERE id = ?", (conv_id,))
            conn.commit()
            return cursor.rowcount > 0

    def add_message(
        self,
        conv_id: str,
        role: str,
        content: str,
        mode: Optional[str] = None,
        citations: Optional[List[Any]] = None,
        agent_steps: Optional[List[Any]] = None,
    ) -> Dict[str, Any]:
        """Adds a message to an existing conversation."""
        msg_id = f"msg-{uuid.uuid4().hex[:12]}"
        now = datetime.utcnow().isoformat()
        citations_json = json.dumps(citations or [])
        agent_steps_json = json.dumps(agent_steps or [])

        with self._get_connection() as conn:
            # Ensure conversation exists
            exists = conn.execute(
                "SELECT id, title FROM conversations WHERE id = ?", (conv_id,)
            ).fetchone()
            if not exists:
                conn.execute(
                    "INSERT INTO conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                    (conv_id, content[:30] or "New Chat", mode or "auto", now, now),
                )
            else:
                # If first message and title is default, update title to snippet of query
                if exists["title"] in ("New Chat", "Untitled Chat") and role == "user":
                    summary_title = content[:35].strip()
                    if len(content) > 35:
                        summary_title += "..."
                    conn.execute(
                        "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                        (summary_title, now, conv_id),
                    )
                else:
                    conn.execute(
                        "UPDATE conversations SET updated_at = ? WHERE id = ?",
                        (now, conv_id),
                    )

            conn.execute(
                """
                INSERT INTO messages (id, conversation_id, role, content, mode, citations_json, agent_steps_json, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    msg_id,
                    conv_id,
                    role,
                    content,
                    mode,
                    citations_json,
                    agent_steps_json,
                    now,
                ),
            )
            conn.commit()

        return {
            "id": msg_id,
            "conversation_id": conv_id,
            "role": role,
            "content": content,
            "mode": mode,
            "citations": citations or [],
            "agent_steps": agent_steps or [],
            "timestamp": now,
        }

    def get_messages(self, conv_id: str, limit: int = 50) -> List[Dict[str, Any]]:
        """Gets recent messages for context memory in a conversation."""
        with self._get_connection() as conn:
            cursor = conn.execute(
                "SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp DESC LIMIT ?",
                (conv_id, limit),
            )
            rows = cursor.fetchall()
            messages = []
            for r in reversed(rows):
                messages.append(
                    {
                        "id": r["id"],
                        "role": r["role"],
                        "content": r["content"],
                        "mode": r["mode"],
                        "timestamp": r["timestamp"],
                    }
                )
            return messages

    def clear_messages(self, conv_id: str) -> bool:
        """Clears all messages in a conversation without deleting the session."""
        now = datetime.utcnow().isoformat()
        with self._get_connection() as conn:
            conn.execute("DELETE FROM messages WHERE conversation_id = ?", (conv_id,))
            conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?", (now, conv_id)
            )
            conn.commit()
            return True


conversation_memory = ConversationMemory()
