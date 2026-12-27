from fastapi import APIRouter, BackgroundTasks, HTTPException, Query
from database import get_db
from models import AnalysisResponse
from services.analyzer import analyze_diary
from services.memory_extraction import extract_memories_background
from services.knowledge import refresh_for_diary

router = APIRouter(prefix="/api/diaries", tags=["analyze"])


@router.get("/analysis/pending")
async def pending_analysis():
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT d.id, d.date, d.title FROM diaries d "
            "LEFT JOIN analyses a ON a.diary_id = d.id "
            "WHERE a.id IS NULL ORDER BY d.date DESC, d.id DESC"
        )
        return [dict(row) for row in await cursor.fetchall()]
    finally:
        await db.close()


@router.post("/{diary_id}/analyze", response_model=AnalysisResponse)
async def analyze(diary_id: int, background_tasks: BackgroundTasks, force: bool = Query(False)):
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

        # LLMError（未配置 Key / Key 无效 / 连接失败等）由全局异常处理器转为 {detail, code}
        result = await analyze_diary(diary["content"])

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
        background_tasks.add_task(extract_memories_background, diary_id)
        background_tasks.add_task(refresh_for_diary, diary_id)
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
