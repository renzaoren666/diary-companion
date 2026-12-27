import re
from models import AnalysisResult
from services.llm import chat
from services.memory import memory_context
from paths import prompt_path


PROMPT_PATH = prompt_path("diary_analysis.txt")


def load_system_prompt() -> str:
    with open(PROMPT_PATH, "r", encoding="utf-8") as f:
        return f.read()


def parse_analysis_output(text: str) -> AnalysisResult:
    keywords = _extract_tag(text, "keywords")
    clues = _extract_tag(text, "clues")
    advice = _extract_tag(text, "advice")
    quote = _extract_tag(text, "quote")
    quote_author = _extract_tag(text, "quote_author")

    return AnalysisResult(
        keywords=keywords or "",
        clues=clues or "",
        advice=advice or "",
        quote=quote or "",
        quote_author=quote_author or "",
    )


def _extract_tag(text: str, tag: str) -> str:
    # 优先匹配完整闭合标签
    pattern = rf"<{tag}>\s*(.*?)\s*</{tag}>"
    match = re.search(pattern, text, re.DOTALL)
    if match:
        return match.group(1).strip()

    # 容错：只有开始标签（LLM 输出被 max_tokens 截断）——提取到下一个标签或文本末尾，
    # 避免因为闭合标签缺失而丢失已生成的内容
    open_pattern = rf"<{tag}>\s*(.*)"
    match = re.search(open_pattern, text, re.DOTALL)
    if not match:
        return ""
    rest = match.group(1).strip()
    next_tag = re.search(r"<[^>]+>", rest)
    if next_tag:
        rest = rest[: next_tag.start()]
    return rest.strip()


async def analyze_diary(diary_content: str) -> AnalysisResult:
    system_prompt = load_system_prompt()
    memory = await memory_context(query=diary_content)
    if memory:
        system_prompt += "\n\n" + memory
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": f"请分析以下日记：\n\n{diary_content}"},
    ]
    response_text = await chat(messages, temperature=0.7, max_tokens=8192)
    return parse_analysis_output(response_text)
