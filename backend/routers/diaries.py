from fastapi import APIRouter, HTTPException
from database import get_db
from models import DiaryCreate, DiaryUpdate, DiaryResponse
from services.title_extractor import extract_title
from services.embeddings import index_diary, delete_diary_index
from config import settings
import os
import asyncio

router = APIRouter(prefix="/api/diaries", tags=["diaries"])


def _schedule_index(diary_id: int, content: str):
    """后台异步索引日记，不阻塞 API 响应"""
    asyncio.create_task(index_diary(settings.db_path, diary_id, content))


def _write_md(date_str: str, content: str) -> str:
    """在 diaries/ 下创建 YYYY-MM-DD.md 文件，返回完整路径"""
    filename = f"{date_str}.md"
    path = os.path.join(settings.md_storage_dir, filename)
    os.makedirs(settings.md_storage_dir, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)
    return path


@router.get("", response_model=list[DiaryResponse])
async def list_diaries():
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT id, content, date, source_path, title, created_at, updated_at FROM diaries ORDER BY date DESC, id DESC"
        )
        rows = await cursor.fetchall()
        return [dict(row) for row in rows]
    finally:
        await db.close()


@router.post("", response_model=DiaryResponse)
async def create_diary(body: DiaryCreate):
    db = await get_db()
    try:
        title = getattr(body, 'title', None) or extract_title(body.content)
        # 在 diaries/ 下创建对应的 .md 文件
        source_path = _write_md(body.date, body.content)
        cursor = await db.execute(
            "INSERT INTO diaries (content, date, source_path, title) VALUES (?, ?, ?, ?)",
            (body.content, body.date, source_path, title),
        )
        await db.commit()
        diary_id = cursor.lastrowid
        cursor = await db.execute("SELECT * FROM diaries WHERE id = ?", (diary_id,))
        row = await cursor.fetchone()
        # 后台索引
        _schedule_index(diary_id, body.content)
        return dict(row)
    finally:
        await db.close()


@router.get("/{diary_id}", response_model=DiaryResponse)
async def get_diary(diary_id: int):
    db = await get_db()
    try:
        cursor = await db.execute("SELECT * FROM diaries WHERE id = ?", (diary_id,))
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="日记不存在")
        return dict(row)
    finally:
        await db.close()


@router.put("/{diary_id}", response_model=DiaryResponse)
async def update_diary(diary_id: int, body: DiaryUpdate):
    db = await get_db()
    try:
        # 若需更新内容，先取源文件路径（用于写回，保持文件夹与数据库双向一致）
        source_path = None
        if body.content is not None:
            cursor = await db.execute(
                "SELECT source_path FROM diaries WHERE id = ?", (diary_id,)
            )
            row = await cursor.fetchone()
            if row:
                source_path = row[0]

        sets = []
        params = []
        if body.content is not None:
            sets.append("content = ?")
            params.append(body.content)
        if body.title is not None:
            sets.append("title = ?")
            params.append(body.title)
        if body.date is not None:
            sets.append("date = ?")
            params.append(body.date)
        if sets:
            sets.append("updated_at = datetime('now')")
            params.append(diary_id)
            await db.execute(
                f"UPDATE diaries SET {', '.join(sets)} WHERE id = ?",
                tuple(params),
            )
            await db.commit()

        # 写回源文件，让文件夹中的 .md 与数据库内容保持一致
        if body.content is not None and source_path and os.path.exists(source_path):
            with open(source_path, "w", encoding="utf-8") as f:
                f.write(body.content)

        cursor = await db.execute("SELECT * FROM diaries WHERE id = ?", (diary_id,))
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="日记不存在")
        # 重新索引（内容已变更）
        if body.content is not None:
            _schedule_index(diary_id, body.content)
        return dict(row)
    finally:
        await db.close()


@router.delete("/{diary_id}")
async def delete_diary(diary_id: int):
    db = await get_db()
    try:
        # 先查出文件路径再删数据库
        cursor = await db.execute(
            "SELECT source_path FROM diaries WHERE id = ?", (diary_id,)
        )
        row = await cursor.fetchone()
        source_path = row[0] if row else None

        cursor = await db.execute("DELETE FROM diaries WHERE id = ?", (diary_id,))
        await db.commit()
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="日记不存在")

        # 同步删除源文件
        if source_path and os.path.exists(source_path):
            os.remove(source_path)

        # 删除向量索引
        asyncio.create_task(delete_diary_index(settings.db_path, diary_id))
        return {"ok": True}
    finally:
        await db.close()
