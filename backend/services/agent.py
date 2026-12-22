"""
Agent 循环：工具调用 → 执行 → 结果反馈 → 继续，最多 N 次迭代。

通过异步生成器产出 SSE 事件，供路由层流式传输到前端。
"""
import json
import logging
from services.llm import chat_stream, LLMError

MAX_ITERATIONS = 5


async def run_agent(
    messages: list[dict],
    tools: list[dict],
    tool_handlers: dict,
    temperature: float = 0.7,
    max_tokens: int = 2048,
):
    """
    异步生成器，yield 流式事件 dict：

    - {"type": "thinking", "content": "..."}      AI 开始思考
    - {"type": "tool_call", "name": "...", "args": "..."}   工具调用
    - {"type": "tool_result", "name": "...", "result": "..."}   工具返回
    - {"type": "token", "content": "..."}          最终回复的 token
    - {"type": "done"}                             完成
    - {"type": "error", "message": "..."}          错误
    """

    iteration = 0
    while iteration < MAX_ITERATIONS:
        iteration += 1
        tool_calls_map: dict[int, dict] = {}  # index -> {id, name, args_str}
        content_buffer = ""

        logger = logging.getLogger("uvicorn")
        logger.info("=== Agent 第 %d 轮 LLM 调用 (共 %d 条消息) ===", iteration, len(messages))

        try:
            stream = chat_stream(
                messages=messages,
                tools=tools,
                tool_choice="auto" if iteration < MAX_ITERATIONS else "none",
                temperature=temperature,
                max_tokens=max_tokens,
            )
        except LLMError as e:
            yield {"type": "error", "message": e.message, "code": e.code}
            return

        try:
            async for chunk in stream:
                delta = chunk.choices[0].delta if chunk.choices else None
                if delta is None:
                    continue

                # 收集工具调用
                if hasattr(delta, 'tool_calls') and delta.tool_calls:
                    for tc in delta.tool_calls:
                        idx = tc.index
                        if idx not in tool_calls_map:
                            tool_calls_map[idx] = {
                                "id": tc.id or "",
                                "name": tc.function.name if tc.function else "",
                                "args_str": "",
                            }
                        if tc.function and tc.function.arguments:
                            tool_calls_map[idx]["args_str"] += tc.function.arguments

                # 收集文本内容
                if hasattr(delta, 'content') and delta.content:
                    content_buffer += delta.content
                    yield {"type": "token", "content": delta.content}

        except LLMError as e:
            yield {"type": "error", "message": e.message, "code": e.code}
            return

        # 如果没有工具调用，完成
        if not tool_calls_map:
            yield {"type": "done"}
            return


        # 将 assistant 的消息（含 tool_calls）加入历史
        assistant_tool_calls = []
        for idx in sorted(tool_calls_map.keys()):
            tc = tool_calls_map[idx]
            assistant_tool_calls.append({
                "id": tc["id"],
                "type": "function",
                "function": {
                    "name": tc["name"],
                    "arguments": tc["args_str"],
                },
            })

        messages.append({
            "role": "assistant",
            "content": content_buffer or None,
            "tool_calls": assistant_tool_calls,
        })

        # 执行工具并 yield 结果
        read_diary_count = 0
        for idx in sorted(tool_calls_map.keys()):
            tc = tool_calls_map[idx]
            tool_name = tc["name"]
            yield {"type": "tool_call", "name": tool_name, "args": tc["args_str"]}

            # 解析参数并调用
            try:
                args = json.loads(tc["args_str"]) if tc["args_str"].strip() else {}
            except json.JSONDecodeError:
                args = {}

            # 限制每轮 read_diary 调用次数
            if tool_name == "read_diary":
                read_diary_count += 1
                if read_diary_count > 5:
                    result_str = json.dumps({"error": "每轮对话最多读取 5 篇日记的完整内容，请选择最重要的继续阅读"}, ensure_ascii=False)
                    yield {"type": "tool_result", "name": tool_name, "result": result_str}
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc["id"],
                        "content": result_str,
                    })
                    continue

            if tool_name in tool_handlers:
                try:
                    result = await tool_handlers[tool_name](**args)
                    result_str = json.dumps(result, ensure_ascii=False, indent=2)
                    yield {"type": "tool_result", "name": tool_name, "result": result_str}
                except Exception as e:
                    result_str = json.dumps({"error": str(e)}, ensure_ascii=False)
                    yield {"type": "tool_result", "name": tool_name, "result": result_str}
            else:
                result_str = json.dumps({"error": f"未知工具: {tool_name}"}, ensure_ascii=False)
                yield {"type": "tool_result", "name": tool_name, "result": result_str}

            messages.append({
                "role": "tool",
                "tool_call_id": tc["id"],
                "content": result_str,
            })

    # 达到最大迭代次数
    yield {"type": "done"}
