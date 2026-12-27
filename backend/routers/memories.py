from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from database import get_db
from services.memory_extraction import extract_memories

router = APIRouter(prefix="/api/memories", tags=["memories"])
Category = Literal["目标", "人物", "偏好", "主题", "其他"]
MAX_ENABLED = 20


class MemoryInput(BaseModel):
    content: str = Field(min_length=1, max_length=200)
    category: Category = "其他"
    enabled: bool = True
    pinned: bool = False

    @field_validator("content", mode="before")
    @classmethod
    def normalize_content(cls, value):
        return value.strip() if isinstance(value, str) else value


class MemoryUpdate(BaseModel):
    content: str | None = Field(default=None, min_length=1, max_length=200)
    category: Category | None = None
    enabled: bool | None = None
    pinned: bool | None = None

    @field_validator("content", mode="before")
    @classmethod
    def normalize_content(cls, value):
        return value.strip() if isinstance(value, str) else value


class MemoryResponse(MemoryInput):
    id: int
    source: str
    source_diary_id: int | None
    created_at: str
    updated_at: str


@router.post("/extract/{diary_id}")
async def extract_for_diary(diary_id: int):
    return await extract_memories(diary_id)


@router.get("/{memory_id}/history")
async def memory_history(memory_id: int):
    db = await get_db()
    try:
        cursor = await db.execute("SELECT id FROM memories WHERE id = ?", (memory_id,))
        if not await cursor.fetchone():
            raise HTTPException(404, "记忆不存在")
        cursor = await db.execute(
            "SELECT d.id, d.date, d.title FROM memory_sources s "
            "JOIN diaries d ON d.id = s.diary_id WHERE s.memory_id = ? ORDER BY d.date DESC",
            (memory_id,),
        )
        sources = [dict(row) for row in await cursor.fetchall()]
        cursor = await db.execute(
            "SELECT content, category, enabled, pinned, recorded_at FROM memory_versions "
            "WHERE memory_id = ? ORDER BY id DESC", (memory_id,),
        )
        return {"sources": sources, "versions": [dict(row) for row in await cursor.fetchall()]}
    finally:
        await db.close()


async def check_capacity(db):
    cursor = await db.execute("SELECT COUNT(*) FROM memories WHERE enabled = 1")
    if (await cursor.fetchone())[0] >= MAX_ENABLED:
        raise HTTPException(400, "最多启用 20 条记忆，请先停用其他记忆")


@router.get("", response_model=list[MemoryResponse])
async def list_memories():
    db = await get_db()
    try:
        cursor = await db.execute("SELECT * FROM memories ORDER BY pinned DESC, updated_at DESC, id DESC")
        return [dict(row) for row in await cursor.fetchall()]
    finally:
        await db.close()


@router.post("", response_model=MemoryResponse, status_code=201)
async def create_memory(body: MemoryInput):
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        if body.enabled:
            await check_capacity(db)
        cursor = await db.execute(
            "INSERT INTO memories (content, category, enabled, pinned) VALUES (?, ?, ?, ?)",
            (body.content, body.category, body.enabled, body.pinned),
        )
        result = await db.execute("SELECT * FROM memories WHERE id = ?", (cursor.lastrowid,))
        row = dict(await result.fetchone())
        await db.commit()
        return row
    finally:
        await db.close()


@router.put("/{memory_id}", response_model=MemoryResponse)
async def update_memory(memory_id: int, body: MemoryUpdate):
    db = await get_db()
    try:
        await db.execute("BEGIN IMMEDIATE")
        cursor = await db.execute("SELECT * FROM memories WHERE id = ?", (memory_id,))
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(404, "记忆不存在")
        values = dict(row)
        changes = body.model_dump(exclude_none=True)
        if changes.get("enabled") and not values["enabled"]:
            await check_capacity(db)
        values.update(changes)
        await db.execute(
            "UPDATE memories SET content = ?, category = ?, enabled = ?, pinned = ?, "
            "updated_at = datetime('now') WHERE id = ?",
            (values["content"], values["category"], values["enabled"], values["pinned"], memory_id),
        )
        cursor = await db.execute("SELECT * FROM memories WHERE id = ?", (memory_id,))
        result = dict(await cursor.fetchone())
        await db.commit()
        return result
    finally:
        await db.close()


@router.delete("/{memory_id}")
async def delete_memory(memory_id: int):
    db = await get_db()
    try:
        cursor = await db.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
        if not cursor.rowcount:
            raise HTTPException(404, "记忆不存在")
        await db.commit()
        return {"ok": True}
    finally:
        await db.close()
