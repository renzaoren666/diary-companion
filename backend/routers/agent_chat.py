"""
Agent 聊天端点 — SSE 流式输出。

POST /api/chat/stream
"""
import json
import os
import logging
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from database import get_db
from models import ChatRequest
from services.agent import run_agent
from services.memory import memory_context
from services.knowledge import knowledge_context
from services.llm import LLMError, ensure_llm_ready
from services.embeddings import search_similar
from config import settings
from paths import prompt_path

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/api", tags=["chat"])

# ---- 系统提示词 ----
PROMPT_PATH = prompt_path("chat_agent.txt")
with open(PROMPT_PATH, "r", encoding="utf-8") as f:
    AGENT_SYSTEM_PROMPT = f.read()

# ---- 工具定义 ----
TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "search_diaries",
            "description": "语义搜索所有日记。给定一个查询，找出最相关的日记片段。用于查找用户过去提到过的经历、感受、人、事件。",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "搜索查询，用自然语言描述你想找的内容，例如'关于工作的焦虑'、'和家人有关的日记'",
                    },
                    "limit": {
                        "type": "integer",
                        "description": "返回结果数量，默认 5",
                        "default": 5,
                    },
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_diary",
            "description": "读取指定日记的完整内容和分析结果。当你从搜索结果中看到感兴趣的日记时，用此工具阅读全文。",
            "parameters": {
                "type": "object",
                "properties": {
                    "diary_id": {
                        "type": "integer",
                        "description": "日记 ID",
                    },
                },
                "required": ["diary_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_diary_dates",
            "description": "列出所有日记的日期和标题，用于理解用户写日记的时间分布。当需要按时间段查找（如'上个月的日记'、'去年今天的日记'）时使用。",
            "parameters": {
                "type": "object",
                "properties": {
                    "year": {
                        "type": "integer",
                        "description": "筛选年份，留空则返回全部",
                    },
                    "month": {
                        "type": "integer",
                        "description": "筛选月份 (1-12)，留空则返回全部",
                    },
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_current_diary_context",
            "description": "获取用户当前正在查看的日记内容和分析结果。当用户问关于'这篇日记'、'这篇'、'这个'之类的问题时使用。",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": [],
            },
        },
    },
]


@router.post("/chat/stream")
async def chat_stream(body: ChatRequest):
    """
    SSE 流式 Agent 聊天。支持工具调用的多步推理。
    自动创建对话、持久化消息。

    返回格式: text/event-stream
    每行: data: {json}\n\n
    事件类型: thinking, tool_call, tool_result, token, done, error
    """
    # ---- 前置校验：未配置 AI 服务时直接返回 HTTP 错误 ----
    # 必须在创建对话 / 进入 SSE 之前完成，避免留下没有内容的空对话和孤立消息。
    ensure_llm_ready()

    # ---- 自动创建对话 ----
    conversation_id = body.conversation_id

    db = await get_db()
    try:
        if not conversation_id:
            # 用首条消息的前20字作为对话标题
            title = body.message.strip()[:20] or "新对话"
            cursor = await db.execute(
                "INSERT INTO conversations (diary_id, title) VALUES (?, ?)",
                (body.diary_id, title),
            )
            await db.commit()
            conversation_id = cursor.lastrowid

        # ---- 构建初始消息 ----
        messages = [{"role": "system", "content": AGENT_SYSTEM_PROMPT}]
        memory = await memory_context(db, body.message)
        if memory:
            messages.append({"role": "system", "content": memory})
        knowledge = await knowledge_context(body.message, db)
        if knowledge:
            messages.append({"role": "system", "content": knowledge})

        # 注入当前日记上下文
        current_diary_content = ""
        current_analysis = ""
        if body.diary_id:
            cursor = await db.execute(
                "SELECT content, date, title FROM diaries WHERE id = ?",
                (body.diary_id,),
            )
            row = await cursor.fetchone()
            if row:
                current_diary_content = row[0]
                current_diary_meta = f"日期: {row[1]}\n标题: {row[2] or '无'}"
                messages.append({
                    "role": "system",
                    "content": f"用户当前正在查看的日记：\n{current_diary_meta}\n\n{current_diary_content[:5000]}",
                })

            # 注入当前日记的分析
            analysis_cursor = await db.execute(
                "SELECT keywords, clues, advice FROM analyses WHERE diary_id = ?",
                (body.diary_id,),
            )
            analysis_row = await analysis_cursor.fetchone()
            if analysis_row:
                current_analysis = (
                    f"关键词：{analysis_row[0]}\n线索：{analysis_row[1]}\n建议：{analysis_row[2]}"
                )
                messages.append({
                    "role": "system",
                    "content": f"当前日记的历史分析：\n{current_analysis}",
                })

        # 对话历史
        for msg in body.history:
            messages.append(msg)

        # 用户当前消息
        messages.append({"role": "user", "content": body.message})

        logger.info("=== 发送给 LLM 的初始消息 (%d 条) ===", len(messages))
    finally:
        await db.close()

    # ---- 工具处理函数 ----
    diary_id_for_context = body.diary_id  # 闭包捕获

    async def handle_search_diaries(query: str, limit: int = 5):
        limit = min(limit, 20)  # 防止单次搜索返回过多结果
        matches = await search_similar(settings.db_path, query, limit)
        if not matches:
            return {"found": 0, "results": [], "hint": "没有找到相关日记"}

        db2 = await get_db()
        try:
            results = []
            for m in matches:
                cursor = await db2.execute(
                    "SELECT id, date, title, content FROM diaries WHERE id = ?",
                    (m["diary_id"],),
                )
                row = await cursor.fetchone()
                if row:
                    results.append({
                        "diary_id": row[0],
                        "date": row[1],
                        "title": row[2],
                        "snippet": row[3][:300],
                        "relevance": round(1 - m["distance"], 4),
                    })
            return {"found": len(results), "results": results}
        finally:
            await db2.close()

    async def handle_read_diary(diary_id: int):
        db2 = await get_db()
        try:
            cursor = await db2.execute(
                "SELECT id, date, title, content FROM diaries WHERE id = ?",
                (diary_id,),
            )
            row = await cursor.fetchone()
            if not row:
                return {"error": "日记不存在"}

            # 同时获取分析
            ac = await db2.execute(
                "SELECT keywords, clues, advice, quote, quote_author FROM analyses WHERE diary_id = ?",
                (diary_id,),
            )
            ar = await ac.fetchone()

            return {
                "diary_id": row[0],
                "date": row[1],
                "title": row[2],
                "content": row[3],
                "analysis": {
                    "keywords": ar[0] if ar else None,
                    "clues": ar[1] if ar else None,
                    "advice": ar[2] if ar else None,
                    "quote": ar[3] if ar else None,
                    "quote_author": ar[4] if ar else None,
                } if ar else None,
            }
        finally:
            await db2.close()

    async def handle_list_diary_dates(year: int = None, month: int = None):
        db2 = await get_db()
        try:
            if year and month:
                cursor = await db2.execute(
                    "SELECT id, date, title FROM diaries WHERE date LIKE ? ORDER BY date DESC",
                    (f"{year:04d}-{month:02d}%",),
                )
            elif year:
                cursor = await db2.execute(
                    "SELECT id, date, title FROM diaries WHERE date LIKE ? ORDER BY date DESC",
                    (f"{year:04d}%",),
                )
            else:
                cursor = await db2.execute(
                    "SELECT id, date, title FROM diaries ORDER BY date DESC"
                )
            rows = await cursor.fetchall()
            entries = [{"diary_id": r[0], "date": r[1], "title": r[2]} for r in rows]
            return {"total": len(entries), "entries": entries}
        finally:
            await db2.close()

    async def handle_get_current_diary_context():
        if not diary_id_for_context:
            return {"error": "用户当前没有查看任何日记"}
        db2 = await get_db()
        try:
            cursor = await db2.execute(
                "SELECT id, date, title, content FROM diaries WHERE id = ?",
                (diary_id_for_context,),
            )
            row = await cursor.fetchone()
            if not row:
                return {"error": "日记不存在"}

            ac = await db2.execute(
                "SELECT keywords, clues, advice FROM analyses WHERE diary_id = ?",
                (diary_id_for_context,),
            )
            ar = await ac.fetchone()

            return {
                "diary_id": row[0],
                "date": row[1],
                "title": row[2],
                "content": row[3],
                "analysis": {
                    "keywords": ar[0], "clues": ar[1], "advice": ar[2],
                } if ar else None,
            }
        finally:
            await db2.close()

    tool_handlers = {
        "search_diaries": handle_search_diaries,
        "read_diary": handle_read_diary,
        "list_diary_dates": handle_list_diary_dates,
        "get_current_diary_context": handle_get_current_diary_context,
    }

    async def event_stream():
        assistant_full_content = ""
        errored = False
        try:
            async for event in run_agent(messages, TOOLS, tool_handlers):
                if event.get("type") == "token":
                    assistant_full_content += event.get("content", "")
                elif event.get("type") == "error":
                    errored = True
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

            # ---- 持久化消息 ----
            try:
                db2 = await get_db()
                try:
                    # 插入用户消息
                    await db2.execute(
                        "INSERT INTO chat_messages (conversation_id, diary_id, role, content) VALUES (?, ?, ?, ?)",
                        (conversation_id, body.diary_id, "user", body.message),
                    )
                    # 插入 assistant 消息
                    if assistant_full_content:
                        await db2.execute(
                            "INSERT INTO chat_messages (conversation_id, diary_id, role, content) VALUES (?, ?, ?, ?)",
                            (conversation_id, body.diary_id, "assistant", assistant_full_content),
                        )
                    # 更新对话时间
                    await db2.execute(
                        "UPDATE conversations SET updated_at = datetime('now') WHERE id = ?",
                        (conversation_id,),
                    )
                    await db2.commit()
                finally:
                    await db2.close()
            except Exception as e:
                logger.error("持久化消息失败: %s", e)

            # 已经产出 error 事件时不再发送 done，保持单一终止事件
            if errored:
                return

            # done 事件携带 conversation_id
            yield f"data: {json.dumps({'type': 'done', 'conversation_id': conversation_id}, ensure_ascii=False)}\n\n"

        except LLMError as e:
            # ---- 即使出错也持久化已生成的部分 ----
            try:
                db2 = await get_db()
                try:
                    await db2.execute(
                        "INSERT INTO chat_messages (conversation_id, diary_id, role, content) VALUES (?, ?, ?, ?)",
                        (conversation_id, body.diary_id, "user", body.message),
                    )
                    if assistant_full_content:
                        await db2.execute(
                            "INSERT INTO chat_messages (conversation_id, diary_id, role, content) VALUES (?, ?, ?, ?)",
                            (conversation_id, body.diary_id, "assistant", assistant_full_content),
                        )
                    await db2.execute(
                        "UPDATE conversations SET updated_at = datetime('now') WHERE id = ?",
                        (conversation_id,),
                    )
                    await db2.commit()
                finally:
                    await db2.close()
            except Exception as persist_err:
                logger.error("持久化错误消息失败: %s", persist_err)

            yield f"data: {json.dumps({'type': 'error', 'message': e.message, 'code': e.code, 'conversation_id': conversation_id}, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
