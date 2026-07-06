"""
对话管理 CRUD 端点

GET    /api/conversations            — 列出对话
POST   /api/conversations            — 创建对话
GET    /api/conversations/{id}       — 获取单个对话
PUT    /api/conversations/{id}       — 重命名对话
DELETE /api/conversations/{id}       — 删除对话及其消息
GET    /api/conversations/{id}/messages — 获取对话的所有消息
"""
from fastapi import APIRouter, HTTPException
from database import get_db
from models import ConversationCreate, ConversationUpdate, ConversationResponse, ChatMessageResponse

router = APIRouter(prefix="/api", tags=["conversations"])


@router.get("/conversations", response_model=list[ConversationResponse])
async def list_conversations(diary_id: int | None = None):
    """列出对话，可按 diary_id 筛选，按更新时间倒序"""
    db = await get_db()
    try:
        if diary_id is not None:
            cursor = await db.execute(
                "SELECT id, diary_id, title, created_at, updated_at "
                "FROM conversations WHERE diary_id = ? "
                "ORDER BY updated_at DESC",
                (diary_id,),
            )
        else:
            cursor = await db.execute(
                "SELECT id, diary_id, title, created_at, updated_at "
                "FROM conversations ORDER BY updated_at DESC"
            )
        rows = await cursor.fetchall()
        return [
            ConversationResponse(
                id=r[0], diary_id=r[1], title=r[2],
                created_at=r[3], updated_at=r[4],
            )
            for r in rows
        ]
    finally:
        await db.close()


@router.post("/conversations", response_model=ConversationResponse, status_code=201)
async def create_conversation(body: ConversationCreate):
    """创建新对话"""
    db = await get_db()
    try:
        cursor = await db.execute(
            "INSERT INTO conversations (diary_id, title) VALUES (?, ?)",
            (body.diary_id, body.title or "新对话"),
        )
        await db.commit()
        conv_id = cursor.lastrowid

        cursor = await db.execute(
            "SELECT id, diary_id, title, created_at, updated_at "
            "FROM conversations WHERE id = ?",
            (conv_id,),
        )
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=500, detail="创建对话失败")
        return ConversationResponse(
            id=row[0], diary_id=row[1], title=row[2],
            created_at=row[3], updated_at=row[4],
        )
    finally:
        await db.close()


@router.get("/conversations/{conv_id}", response_model=ConversationResponse)
async def get_conversation(conv_id: int):
    """获取单个对话"""
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT id, diary_id, title, created_at, updated_at "
            "FROM conversations WHERE id = ?",
            (conv_id,),
        )
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="对话不存在")
        return ConversationResponse(
            id=row[0], diary_id=row[1], title=row[2],
            created_at=row[3], updated_at=row[4],
        )
    finally:
        await db.close()


@router.put("/conversations/{conv_id}", response_model=ConversationResponse)
async def update_conversation(conv_id: int, body: ConversationUpdate):
    """重命名对话"""
    db = await get_db()
    try:
        cursor = await db.execute(
            "UPDATE conversations SET title = ?, updated_at = datetime('now') WHERE id = ?",
            (body.title, conv_id),
        )
        await db.commit()
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="对话不存在")

        cursor = await db.execute(
            "SELECT id, diary_id, title, created_at, updated_at "
            "FROM conversations WHERE id = ?",
            (conv_id,),
        )
        row = await cursor.fetchone()
        return ConversationResponse(
            id=row[0], diary_id=row[1], title=row[2],
            created_at=row[3], updated_at=row[4],
        )
    finally:
        await db.close()


@router.delete("/conversations/{conv_id}")
async def delete_conversation(conv_id: int):
    """删除对话及其所有消息"""
    db = await get_db()
    try:
        # 先查是否存在
        cursor = await db.execute("SELECT id FROM conversations WHERE id = ?", (conv_id,))
        if not await cursor.fetchone():
            raise HTTPException(status_code=404, detail="对话不存在")

        # 删除消息（CASCADE 由外键处理，但手动删以保证兼容）
        await db.execute("DELETE FROM chat_messages WHERE conversation_id = ?", (conv_id,))
        await db.execute("DELETE FROM conversations WHERE id = ?", (conv_id,))
        await db.commit()
        return {"ok": True}
    finally:
        await db.close()


@router.get("/conversations/{conv_id}/messages", response_model=list[ChatMessageResponse])
async def get_conversation_messages(conv_id: int):
    """获取对话的所有消息，按时间正序"""
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT id, conversation_id, role, content, created_at "
            "FROM chat_messages WHERE conversation_id = ? "
            "ORDER BY created_at ASC",
            (conv_id,),
        )
        rows = await cursor.fetchall()
        return [
            ChatMessageResponse(
                id=r[0], conversation_id=r[1], role=r[2],
                content=r[3], created_at=r[4],
            )
            for r in rows
        ]
    finally:
        await db.close()
