import re

def extract_title(text: str) -> str | None:
    """从 Markdown 文本中提取第一个 # 标题作为日记标题"""
    for line in text.split("\n"):
        stripped = line.strip()
        # 匹配一级标题 # 开头，但排除 ## 等多级标题
        match = re.match(r"^#\s+(.+)", stripped)
        if match:
            title = match[1].strip()
            if title:
                return title
    return None
