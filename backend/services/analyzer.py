import re
import os
from models import AnalysisResult
from services.llm import chat


PROMPT_PATH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "prompts", "diary_analysis.txt")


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
    pattern = rf"<{tag}>\s*(.*?)\s*</{tag}>"
    match = re.search(pattern, text, re.DOTALL)
    return match.group(1).strip() if match else ""


async def analyze_diary(diary_content: str) -> AnalysisResult:
    system_prompt = load_system_prompt()
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": f"请分析以下日记：\n\n{diary_content}"},
    ]
    response_text = await chat(messages, temperature=0.7, max_tokens=2048)
    return parse_analysis_output(response_text)
