from fastapi import APIRouter, HTTPException
from database import get_db
from models import ChatRequest, ChatResponse
from services.llm import chat as llm_chat, LLMError

router = APIRouter(prefix="/api", tags=["chat"])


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

        system_prompt = (
            '你是用户的日记陪伴者，一位温暖、善解人意、有洞察力的朋友。'
            '你了解用户的日记内容，可以针对日记中的经历、情绪和思考进行深入交流。'
            '用「你」来对话，真诚而不居高临下。回答简洁有力（不超过200字）。'
        )

        messages = [{"role": "system", "content": system_prompt}]

        if diary_context:
            messages.append(
                {"role": "system", "content": f"用户当前日记内容：\n{diary_context}\n{analysis_context}"}
            )

        for msg in body.history:
            messages.append(msg)

        messages.append({"role": "user", "content": body.message})

        try:
            reply = await llm_chat(messages, temperature=0.8, max_tokens=512)
        except LLMError as e:
            raise HTTPException(status_code=400, detail=str(e))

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
