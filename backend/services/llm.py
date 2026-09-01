from openai import AsyncOpenAI, APIError, AuthenticationError
from config import settings
from typing import Optional


class LLMError(Exception):
    """LLM 服务调用错误"""
    pass


# deepseek-v4 系列是推理模型：max_tokens 同时约束"思考 token + 正文 token"。
# 若不限制思考预算，思考 token 会挤占正文配额，导致正文被截断
# （表现为分析内容 / 聊天回复后半段丢失，甚至整个正文为空）。
# 这里给思考设一个预算，保证正文有充足空间。
THINKING_BUDGET_TOKENS = 1024


def _thinking_extra_body() -> dict:
    return {"thinking": {"type": "enabled", "budget_tokens": THINKING_BUDGET_TOKENS}}


def get_client() -> AsyncOpenAI:
    if not settings.deepseek_api_key:
        raise LLMError("请先在设置中配置 DeepSeek API Key")
    return AsyncOpenAI(
        api_key=settings.deepseek_api_key,
        base_url=settings.deepseek_base_url,
    )


async def chat(messages: list[dict], temperature: float = 0.7, max_tokens: int = 8192) -> str:
    """普通聊天（无工具调用）"""
    try:
        client = get_client()
        response = await client.chat.completions.create(
            model=settings.deepseek_model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            extra_body=_thinking_extra_body(),
        )
        return response.choices[0].message.content or ""
    except LLMError:
        raise
    except AuthenticationError:
        raise LLMError("API Key 无效，请检查设置中的 DeepSeek API Key")
    except APIError as e:
        raise LLMError(f"AI 服务调用失败：{e.message}" if hasattr(e, 'message') else str(e))
    except Exception as e:
        raise LLMError(f"调用 AI 服务时发生错误：{str(e)}")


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
            "extra_body": _thinking_extra_body(),
        }
        if tools:
            kwargs["tools"] = tools
            kwargs["tool_choice"] = tool_choice

        stream = await client.chat.completions.create(**kwargs)
        async for chunk in stream:
            yield chunk
    except LLMError:
        raise
    except AuthenticationError:
        raise LLMError("API Key 无效，请检查设置中的 DeepSeek API Key")
    except APIError as e:
        raise LLMError(f"AI 服务调用失败：{e.message}" if hasattr(e, 'message') else str(e))
    except Exception as e:
        raise LLMError(f"调用 AI 服务时发生错误：{str(e)}")
