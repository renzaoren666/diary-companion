from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import RedirectResponse
from database import init_db, get_db
from config import settings
from routers import diaries, analyze, chat, settings as settings_router, md_files, agent_chat, conversations
from services.embeddings import index_diary, count_indexed, get_indexed_diary_ids
import asyncio
import logging

logger = logging.getLogger("uvicorn")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    db = await get_db()
    try:
        cursor = await db.execute("SELECT value FROM settings WHERE key = 'deepseek_api_key'")
        row = await cursor.fetchone()
        if row:
            settings.deepseek_api_key = row[0]
    finally:
        await db.close()

    # 启动时批量索引未索引的日记
    asyncio.create_task(_index_pending_diaries())

    yield


async def _index_pending_diaries():
    """后台批量索引尚未加入向量表的日记"""
    rows = []
    try:
        # 通过同步连接（已加载 sqlite-vec 扩展）获取已索引的 ID
        indexed_ids = await get_indexed_diary_ids(settings.db_path)

        db = await get_db()
        try:
            cursor = await db.execute("SELECT COUNT(*) AS cnt FROM diaries")
            total = (await cursor.fetchone())["cnt"]
            pending = total - len(indexed_ids)

            if pending > 0:
                logger.info(f"发现 {pending} 篇未索引日记，开始批量索引...")
                cursor = await db.execute("SELECT id, content FROM diaries")
                all_rows = await cursor.fetchall()
                # 在 Python 侧过滤未索引的日记
                rows = [r for r in all_rows if r["id"] not in indexed_ids]
                logger.info(f"已索引 {len(indexed_ids)}/{total}，等待索引 {len(rows)} 篇")
        finally:
            await db.close()

        for i, row in enumerate(rows):
            try:
                await index_diary(settings.db_path, row["id"], row["content"])
                if (i + 1) % 10 == 0:
                    logger.info(f"索引进度: {i + 1}/{len(rows)}")
            except Exception as e:
                logger.warning(f"索引日记 {row['id']} 失败: {e}")
        if rows:
            logger.info(f"批量索引完成，共 {len(rows)} 篇")
    except Exception as e:
        logger.warning(f"批量索引任务失败（搜索功能可能不可用）: {e}")


app = FastAPI(title="日记陪伴 Agent", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "http://192.168.31.189:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(diaries.router)
app.include_router(analyze.router)
app.include_router(chat.router)
app.include_router(settings_router.router)
app.include_router(md_files.router)
app.include_router(agent_chat.router)
app.include_router(conversations.router)

# 挂载日记源文件目录为静态资源，方便外部同步软件和直接 HTTP 访问
app.mount("/diaries", StaticFiles(directory=settings.md_storage_dir), name="diaries")




@app.get("/")
async def root():
    return RedirectResponse("/docs")


@app.get("/api/health")
async def health():
    return {"status": "ok"}
