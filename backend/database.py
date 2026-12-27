import aiosqlite
import sqlite3
import os
from config import settings


async def get_db():
    db = await aiosqlite.connect(settings.db_path)
    db.row_factory = aiosqlite.Row
    await db.execute("PRAGMA journal_mode=WAL")
    await db.execute("PRAGMA foreign_keys=ON")
    return db


async def init_db():
    db = await get_db()
    try:
        # 基础建表
        await db.executescript("""
            CREATE TABLE IF NOT EXISTS diaries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                date TEXT NOT NULL,
                source_path TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS analyses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                diary_id INTEGER NOT NULL UNIQUE,
                keywords TEXT,
                clues TEXT,
                advice TEXT,
                quote TEXT,
                quote_author TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (diary_id) REFERENCES diaries(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS chat_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                diary_id INTEGER,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (diary_id) REFERENCES diaries(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT '其他',
                source TEXT NOT NULL DEFAULT 'manual',
                source_diary_id INTEGER REFERENCES diaries(id) ON DELETE SET NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                pinned INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS md_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                diary_id INTEGER,
                filename TEXT NOT NULL,
                original_name TEXT NOT NULL,
                stored_path TEXT NOT NULL,
                file_size INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (diary_id) REFERENCES diaries(id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_analyses_diary_id ON analyses(diary_id);
            CREATE INDEX IF NOT EXISTS idx_md_files_diary_id ON md_files(diary_id);
        """)
        await db.commit()

        # 迁移：旧表可能缺少 title 列
        await _migrate_add_title_column(db)
        # 迁移：对话管理功能
        await _migrate_add_conversation_table(db)
    finally:
        await db.close()

    # 初始化向量表（需要 sqlite-vec 扩展，在同步连接上操作）
    _init_vec_db()


async def _migrate_add_title_column(db):
    """为旧版 diaries 表添加 title 列（兼容迁移）"""
    cursor = await db.execute("PRAGMA table_info(diaries)")
    columns = [row[1] for row in await cursor.fetchall()]
    if "title" not in columns:
        await db.execute("ALTER TABLE diaries ADD COLUMN title TEXT")
        await db.commit()


async def _migrate_add_conversation_table(db):
    """为对话管理功能添加 conversations 表和 chat_messages.conversation_id 列"""
    # 1. 创建 conversations 表
    await db.executescript("""
        CREATE TABLE IF NOT EXISTS conversations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            diary_id INTEGER,
            title TEXT NOT NULL DEFAULT '新对话',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (diary_id) REFERENCES diaries(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_conversations_diary_id ON conversations(diary_id);
        CREATE INDEX IF NOT EXISTS idx_conversations_updated_at ON conversations(updated_at);
    """)
    await db.commit()

    # 2. 为 chat_messages 添加 conversation_id 列（如不存在）
    cursor = await db.execute("PRAGMA table_info(chat_messages)")
    columns = [row[1] for row in await cursor.fetchall()]
    if "conversation_id" not in columns:
        await db.execute(
            "ALTER TABLE chat_messages ADD COLUMN conversation_id INTEGER "
            "REFERENCES conversations(id) ON DELETE CASCADE"
        )
        await db.execute(
            "CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation_id "
            "ON chat_messages(conversation_id)"
        )
        await db.commit()


def _init_vec_db():
    """初始化 sqlite-vec 向量虚拟表"""
    try:
        import sqlite_vec
        conn = sqlite3.connect(settings.db_path)
        conn.enable_load_extension(True)
        sqlite_vec.load(conn)
        conn.enable_load_extension(False)
        conn.execute("""
            CREATE VIRTUAL TABLE IF NOT EXISTS diary_embeddings USING vec0(
                diary_id INTEGER,
                embedding float[512]
            );
        """)
        conn.commit()
        conn.close()
        print("向量存储初始化成功")
    except Exception as e:
        print(f"Warning: 向量存储初始化失败（搜索功能不可用）: {e}")
