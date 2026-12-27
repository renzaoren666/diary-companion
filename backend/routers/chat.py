from fastapi import APIRouter, HTTPException
from database import get_db
from models import ChatRequest, ChatResponse
from services.llm import chat as llm_chat
from services.memory import memory_context
from services.knowledge import knowledge_context
from paths import prompt_path

router = APIRouter(prefix="/api", tags=["chat"])

PROMPT_PATH = prompt_path("chat_simple.txt")
with open(PROMPT_PATH, "r", encoding="utf-8") as f:
    SIMPLE_CHAT_SYSTEM_PROMPT = f.read()


@router.post("/chat", response_model=ChatResponse)
async def chat(body: ChatRequest):
    db = await get_db()
    try:
        diary_context = ""
        if body.diary_id:
            cursor = await db.execute(
                "SELECT content FROM diaries WHERE id = ?", (body.diary_id,)
            )
            row = await cursor.fetchone()
            if row:
                diary_context = row[0]

            analysis_cursor = await db.execute(
                "SELECT keywords, clues, advice FROM analyses WHERE diary_id = ?",
                (body.diary_id,),
            )
            analysis_row = await analysis_cursor.fetchone()
            analysis_context = ""
            if analysis_row:
                analysis_context = (
                    f"\n此前对该日记的分析：\n"
                    f"关键词：{analysis_row[0]}\n"
                    f"线索：{analysis_row[1]}\n"
                    f"建议：{analysis_row[2]}\n"
                )

        messages = [{"role": "system", "content": SIMPLE_CHAT_SYSTEM_PROMPT}]
        memory = await memory_context(db, body.message + "\n" + diary_context[:1000])
        if memory:
            messages.append({"role": "system", "content": memory})
        knowledge = await knowledge_context(body.message, db)
        if knowledge:
            messages.append({"role": "system", "content": knowledge})

        if diary_context:
            messages.append(
                {"role": "system", "content": f"用户当前日记内容：\n{diary_context}\n{analysis_context}"}
            )

        for msg in body.history:
            messages.append(msg)

        messages.append({"role": "user", "content": body.message})

        # LLMError 由全局异常处理器返回友好 detail + code，且失败时不写入消息
        reply = await llm_chat(messages, temperature=0.8, max_tokens=512)

        await db.execute(
            "INSERT INTO chat_messages (diary_id, role, content) VALUES (?, ?, ?)",
            (body.diary_id, "user", body.message),
        )
        await db.execute(
            "INSERT INTO chat_messages (diary_id, role, content) VALUES (?, ?, ?)",
            (body.diary_id, "assistant", reply),
        )
        await db.commit()

        return ChatResponse(reply=reply)
    finally:
        await db.close()
