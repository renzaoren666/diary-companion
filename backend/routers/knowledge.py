import json

from fastapi import APIRouter, HTTPException

from database import get_db
from services.knowledge import available_periods, refresh_summary

router = APIRouter(prefix="/api/knowledge", tags=["knowledge"])


@router.get("")
async def list_knowledge():
    periods = await available_periods()
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT id, kind, period, content, source_ids, updated_at, stale "
            "FROM knowledge_summaries ORDER BY updated_at DESC, id DESC"
        )
        summaries = [dict(row) for row in await cursor.fetchall()]
        for summary in summaries:
            summary["source_ids"] = json.loads(summary["source_ids"])
        return {"periods": periods, "summaries": summaries}
    finally:
        await db.close()


@router.post("/{kind}/{period}/refresh")
async def refresh_knowledge(kind: str, period: str):
    return await refresh_summary(kind, period)


@router.get("/{summary_id}/history")
async def summary_history(summary_id: int):
    db = await get_db()
    try:
        cursor = await db.execute("SELECT source_ids FROM knowledge_summaries WHERE id = ?", (summary_id,))
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(404, "摘要不存在")
        ids = json.loads(row["source_ids"])
        sources = []
        for diary_id in ids:
            cursor = await db.execute("SELECT id, date, title FROM diaries WHERE id = ?", (diary_id,))
            diary = await cursor.fetchone()
            if diary:
                sources.append(dict(diary))
        cursor = await db.execute(
            "SELECT content, source_ids, recorded_at FROM knowledge_summary_versions "
            "WHERE summary_id = ? ORDER BY id DESC", (summary_id,),
        )
        versions = [dict(r) for r in await cursor.fetchall()]
        for version in versions:
            version["source_ids"] = json.loads(version["source_ids"])
        return {"sources": sources, "versions": versions}
    finally:
        await db.close()
