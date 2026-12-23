from pydantic import BaseModel, Field, field_validator
from typing import Optional, Literal
from datetime import date as DateType


class DiaryCreate(BaseModel):
    content: str
    date: str
    source_path: Optional[str] = None
    title: Optional[str] = None


class DiaryUpdate(BaseModel):
    content: Optional[str] = None
    title: Optional[str] = None
    date: Optional[str] = None


class DiaryResponse(BaseModel):
    id: int
    content: str
    date: str
    source_path: Optional[str] = None
    title: Optional[str] = None
    created_at: str
    updated_at: str


class AnalysisResult(BaseModel):
    keywords: str
    clues: str
    advice: str
    quote: str
    quote_author: str


class AnalysisResponse(BaseModel):
    id: int
    diary_id: int
    keywords: str
    clues: str
    advice: str
    quote: str
    quote_author: str
    created_at: str


class ChatRequest(BaseModel):
    message: str
    diary_id: Optional[int] = None
    conversation_id: Optional[int] = None
    history: list[dict] = []

    model_config = {"extra": "allow"}


class ChatResponse(BaseModel):
    reply: str


# ---- 对话管理 ----

class ConversationCreate(BaseModel):
    diary_id: Optional[int] = None
    title: Optional[str] = "新对话"


class ConversationUpdate(BaseModel):
    title: str

    @field_validator("title")
    @classmethod
    def normalize_title(cls, value: str) -> str:
        title = value.strip()
        if not title:
            raise ValueError("对话标题不能为空")
        if len(title) > 50:
            raise ValueError("对话标题不能超过 50 个字符")
        return title


class ConversationResponse(BaseModel):
    id: int
    diary_id: Optional[int] = None
    title: str
    created_at: str
    updated_at: str


class ChatMessageResponse(BaseModel):
    id: int
    conversation_id: int
    role: str
    content: str
    created_at: str


class SettingsUpdate(BaseModel):
    deepseek_api_key: Optional[str] = None
    deepseek_base_url: Optional[str] = None
    deepseek_model: Optional[str] = None
    md_storage_dir: Optional[str] = None


class MdFileResponse(BaseModel):
    id: int
    diary_id: Optional[int] = None
    filename: str
    original_name: str
    file_size: int
    created_at: str


# ---- SSE 流式聊天事件类型 ----

class StreamEvent(BaseModel):
    """SSE 流式聊天中每个事件的统一模型"""
    type: Literal["thinking", "tool_call", "tool_result", "token", "done", "error"]
    content: Optional[str] = None       # thinking / token / error 的消息内容
    name: Optional[str] = None          # tool_call / tool_result 的工具名
    args: Optional[str] = None          # tool_call 的参数 JSON
    result: Optional[str] = None        # tool_result 的结果 JSON
    message: Optional[str] = None       # error 的详细信息
    code: Optional[str] = None          # error 的错误码（前端据此给出设置引导）
