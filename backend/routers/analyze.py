from fastapi import APIRouter, HTTPException, Query
from database import get_db
from models import AnalysisResponse
from services.analyzer import analyze_diary
from services.llm import LLMError

router = APIRouter(prefix="/api/diaries", tags=["analyze"])


@router.post("/{diary_id}/analyze", response_model=AnalysisResponse)
async def analyze(diary_id: int, force: bool = Query(False)):
    db = await get_db()
    try:
        cursor = await db.execute("SELECT id, content FROM diaries WHERE id = ?", (diary_id,))
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="日记不存在")

        diary = dict(row)

        # ---- 防重复：已有分析且未强制重分析，直接返回缓存 ----
        if not force:
            exist_cursor = await db.execute(
                "SELECT * FROM analyses WHERE diary_id = ?", (diary_id,)
            )
            existing = await exist_cursor.fetchone()
            if existing:
                return dict(existing)

        try:
            result = await analyze_diary(diary["content"])
        except LLMError as e:
            raise HTTPException(status_code=400, detail=str(e))

        await db.execute(
            """INSERT OR REPLACE INTO analyses (diary_id, keywords, clues, advice, quote, quote_author)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (diary_id, result.keywords, result.clues, result.advice, result.quote, result.quote_author),
        )
        await db.commit()

        cursor = await db.execute(
            "SELECT * FROM analyses WHERE diary_id = ?", (diary_id,)
        )
        analysis_row = await cursor.fetchone()
        return dict(analysis_row)
    finally:
        await db.close()


@router.get("/{diary_id}/analyze", response_model=AnalysisResponse)
async def get_analysis(diary_id: int):
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT * FROM analyses WHERE diary_id = ?", (diary_id,)
        )
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="该日记尚未分析")
        return dict(row)
    finally:
        await db.close()
