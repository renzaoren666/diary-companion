import logging
from typing import Optional
from urllib.parse import urlparse

from openai import (
    AsyncOpenAI,
    APIError,
    APIConnectionError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    NotFoundError,
    PermissionDeniedError,
    RateLimitError,
)
from config import settings

logger = logging.getLogger("uvicorn")


# ---- 错误类型 ----

class LLMError(Exception):
    """AI 服务调用错误的基类，code 供前端做针对性引导。"""

    code = "llm_error"

    def __init__(self, message: str, code: Optional[str] = None):
        super().__init__(message)
        self.message = message
        if code:
            self.code = code


class MissingAPIKeyError(LLMError):
    code = "api_key_missing"


class InvalidAPIKeyError(LLMError):
    code = "invalid_api_key"


# ---- 配置判断 ----

# 本机地址允许不填 API Key（Ollama / LM Studio 等本地 OpenAI 兼容服务）
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "0.0.0.0", "host.docker.internal"}


def is_local_base_url(base_url: str) -> bool:
    try:
        host = (urlparse((base_url or "").strip()).hostname or "").lower()
    except ValueError:
        return False
    return host in _LOCAL_HOSTS or host.endswith(".local")


def key_required() -> bool:
    return not is_local_base_url(settings.deepseek_base_url)


def is_llm_ready() -> bool:
    """当前配置是否足以发起 AI 请求（本地服务允许无 Key）。"""
    return bool((settings.deepseek_api_key or "").strip()) or not key_required()


def ensure_llm_ready() -> None:
    if is_llm_ready():
        return
    raise MissingAPIKeyError(
        "还没有配置 AI 服务：请在右上角「设置 → API 设置」中填写 API Key（本机模型服务可留空）后重试"
    )


# deepseek-v4 系列是推理模型：max_tokens 同时约束"思考 token + 正文 token"。
# 若不限制思考预算，思考 token 会挤占正文配额，导致正文被截断
# （表现为分析内容 / 聊天回复后半段丢失，甚至整个正文为空）。
# 这里给思考设一个预算，保证正文有充足空间。
THINKING_BUDGET_TOKENS = 1024


def _is_official_deepseek() -> bool:
    try:
        host = (urlparse((settings.deepseek_base_url or "").strip()).hostname or "").lower()
    except ValueError:
        return False
    return host == "deepseek.com" or host.endswith(".deepseek.com")


def _thinking_enabled() -> bool:
    """是否发送 DeepSeek 专有的 thinking 参数。

    - DIARY_THINKING_MODE=on / off 可强制开关；
    - auto（默认）：仅 DeepSeek 官方端点上的 v4 系列模型发送，避免任意厂商因
      不认识 extra_body 里的 thinking 字段而返回 400。
    """
    mode = (settings.thinking_mode or "auto").strip().lower()
    if mode in ("on", "true", "1", "enabled"):
        return True
    if mode in ("off", "false", "0", "disabled"):
        return False
    return _is_official_deepseek() and "v4" in (settings.deepseek_model or "").lower()


def _thinking_kwargs() -> dict:
    if not _thinking_enabled():
        return {}
    return {"extra_body": {"thinking": {"type": "enabled", "budget_tokens": THINKING_BUDGET_TOKENS}}}


# ---- 客户端与错误归类 ----

def get_client(timeout: Optional[float] = None) -> AsyncOpenAI:
    ensure_llm_ready()
    kwargs = {
        "api_key": (settings.deepseek_api_key or "").strip() or "not-needed",
        "base_url": (settings.deepseek_base_url or "").strip() or "https://api.deepseek.com",
    }
    if timeout is not None:
        kwargs["timeout"] = timeout
    return AsyncOpenAI(**kwargs)


def _clean_detail(text: str, limit: int = 200) -> str:
    cleaned = " ".join(str(text or "").split())
    return cleaned if len(cleaned) <= limit else cleaned[:limit] + "…"


def _classify_error(e: Exception) -> LLMError:
    """把 OpenAI SDK / 各厂商返回的异常翻译成可操作的友好提示。"""
    if isinstance(e, LLMError):
        return e

    model = settings.deepseek_model
    if isinstance(e, AuthenticationError):
        return InvalidAPIKeyError("API Key 无效或已过期，请检查设置中的 API Key 是否正确")
    if isinstance(e, PermissionDeniedError):
        return LLMError("当前 API Key 没有访问该模型的权限，请检查模型名称或账号权限", code="permission_denied")
    if isinstance(e, NotFoundError):
        return LLMError(
            f"模型或接口地址不存在，请检查模型名称「{model}」和 Base URL 是否正确",
            code="model_or_endpoint_not_found",
        )
    if isinstance(e, RateLimitError):
        return LLMError("AI 服务请求过于频繁或账户额度不足，请稍后重试", code="rate_limited")
    if isinstance(e, APITimeoutError):
        return LLMError("连接 AI 服务超时，请检查 Base URL 与网络后重试", code="timeout")
    if isinstance(e, APIConnectionError):
        return LLMError("无法连接到 AI 服务，请检查 Base URL 和网络是否可达", code="connection_error")
    if isinstance(e, BadRequestError):
        return LLMError(
            f"AI 服务拒绝了请求（可能是模型名称或参数与厂商不兼容）：{_clean_detail(getattr(e, 'message', str(e)))}",
            code="bad_request",
        )
    if isinstance(e, APIError):
        status = getattr(e, "status_code", None)
        suffix = f"（HTTP {status}）" if status else ""
        return LLMError(
            f"AI 服务返回错误{suffix}：{_clean_detail(getattr(e, 'message', str(e)))}",
            code="api_error",
        )
    return LLMError(f"调用 AI 服务时发生错误：{_clean_detail(str(e))}", code="llm_error")


def _log_failure(e: Exception) -> None:
    if not isinstance(e, LLMError):
        logger.warning("LLM 调用失败：%s", type(e).__name__)


# ---- 对外接口 ----

async def chat(messages: list[dict], temperature: float = 0.7, max_tokens: int = 8192) -> str:
    """普通聊天（无工具调用），适用于任意 OpenAI 兼容厂商。"""
    try:
        client = get_client()
        response = await client.chat.completions.create(
            model=settings.deepseek_model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            **_thinking_kwargs(),
        )
        return response.choices[0].message.content or ""
    except Exception as e:
        _log_failure(e)
        raise _classify_error(e) from e


async def chat_stream(
    messages: list[dict],
    tools: Optional[list[dict]] = None,
    tool_choice: str = "auto",
    temperature: float = 0.7,
    max_tokens: int = 2048,
):
    """流式聊天，支持工具调用。返回异步生成器，yield 每个 delta chunk。"""
    try:
        client = get_client()
        kwargs = {
            "model": settings.deepseek_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
            "stream_options": {"include_usage": True},
            **_thinking_kwargs(),
        }
        if tools:
            kwargs["tools"] = tools
            kwargs["tool_choice"] = tool_choice

        stream = await client.chat.completions.create(**kwargs)
        async for chunk in stream:
            yield chunk
    except Exception as e:
        _log_failure(e)
        raise _classify_error(e) from e


async def test_connection() -> str:
    """用当前生效的配置发一次最小请求，验证 Base URL / 模型 / Key。"""
    return await chat(
        [{"role": "user", "content": "这是一次连接测试，请只回复：OK"}],
        temperature=0,
        max_tokens=2048,
    )
