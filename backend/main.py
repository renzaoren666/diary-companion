from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from database import init_db, get_db
from config import settings
from paths import frontend_dist_default
from static_mount import set_app, remount_diaries
from routers import diaries, analyze, chat, settings as settings_router, md_files, agent_chat, conversations
from routers import memories
from routers import knowledge
from services.embeddings import index_diary, count_indexed, get_indexed_diary_ids
from services.llm import LLMError
import asyncio
import os
import logging

logger = logging.getLogger("uvicorn")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    db = await get_db()
    try:
        # 从数据库加载持久化的设置（API Key、日记存储目录等）
        cursor = await db.execute("SELECT key, value FROM settings")
        rows = await cursor.fetchall()
        for key, value in rows:
            if key == "deepseek_api_key":
                settings.deepseek_api_key = value
            elif key == "deepseek_base_url" and value:
                settings.deepseek_base_url = value
            elif key == "deepseek_model" and value:
                settings.deepseek_model = value
            elif key == "md_storage_dir":
                settings.md_storage_dir = value
    finally:
        await db.close()

    # 将 /diaries 静态路由挂载到（可能自定义的）日记目录
    remount_diaries()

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

@app.exception_handler(LLMError)
async def llm_error_handler(request, exc: LLMError):
    """AI 调用失败统一返回 {detail, code}，前端据此展示友好提示与设置入口。"""
    return JSONResponse(status_code=400, content={"detail": exc.message, "code": exc.code})


app.include_router(diaries.router)
app.include_router(analyze.router)
app.include_router(chat.router)
app.include_router(settings_router.router)
app.include_router(md_files.router)
app.include_router(agent_chat.router)
app.include_router(conversations.router)
app.include_router(memories.router)
app.include_router(knowledge.router)

# 绑定 app，/diaries 静态目录在 lifespan 中挂载（支持用户自定义目录）
set_app(app)




@app.get("/")
async def root():
    if HAS_FRONTEND:
        return FileResponse(FRONTEND_INDEX)
    return RedirectResponse("/docs")


@app.get("/api/health")
async def health():
    return {"status": "ok"}


# ---- 构建后的前端（桌面壳与生产式运行同源托管） ----
# 注意：兜底路由必须最后注册，且位于静态 /diaries 挂载（lifespan 中插入）之后。
FRONTEND_DIST = os.path.realpath(settings.frontend_dist or frontend_dist_default())
FRONTEND_INDEX = os.path.join(FRONTEND_DIST, "index.html")
HAS_FRONTEND = os.path.isfile(FRONTEND_INDEX)

if HAS_FRONTEND:
    @app.get("/{full_path:path}", include_in_schema=False)
    async def frontend_or_spa_fallback(full_path: str):
        # 未匹配到的 /api 路径必须保持 404，不能回退到 index.html
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = os.path.realpath(os.path.join(FRONTEND_DIST, full_path))
        if (
            candidate.startswith(FRONTEND_DIST + os.sep)
            and os.path.isfile(candidate)
        ):
            return FileResponse(candidate)
        # SPA 兜底：未知页面路径返回入口 HTML
        return FileResponse(FRONTEND_INDEX)

if __name__ == "__main__":
    # 支持 `python backend/main.py` 直接启动（等价于 uvicorn main:app --host 0.0.0.0 --port 8000）
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000)
