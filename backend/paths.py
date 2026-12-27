"""运行时资源目录定位：源码运行与 PyInstaller 冻结运行通用。

只放只读资源（提示词等）的定位逻辑；可写数据目录由 config.py 决定，
桌面壳通过 DIARY_DATA_DIR / DIARY_MD_STORAGE_DIR 注入。
"""
import os
import sys


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def bundle_root() -> str:
    """只读资源的根目录。

    - 源码运行：backend/
    - PyInstaller 冻结运行：sys._MEIPASS（onedir 模式下即 _internal/）
    """
    if is_frozen() and hasattr(sys, "_MEIPASS"):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))


def resource_path(*parts: str) -> str:
    return os.path.join(bundle_root(), *parts)


def prompt_path(filename: str) -> str:
    return resource_path("prompts", filename)


def project_root() -> str:
    """默认可写根目录：源码运行时是仓库根；冻结后是后端可执行文件所在目录。"""
    if is_frozen():
        return os.path.dirname(os.path.abspath(sys.executable))
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def frontend_dist_default() -> str:
    """构建后的前端产物默认位置：仓库 frontend/dist；冻结后 Electron 会注入 DIARY_FRONTEND_DIST。"""
    return os.path.join(project_root(), "frontend", "dist")
