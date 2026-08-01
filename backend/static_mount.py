"""管理 /diaries 静态资源挂载，支持在运行时切换日记存储目录。

main.py 创建 app 后调用 set_app(app) 并 remount_diaries()；
当用户在设置中修改日记文件夹后，routers/settings.py 调用 remount_diaries()
重新挂载到新目录。
"""
import os
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

_app: FastAPI | None = None


def set_app(app: FastAPI):
    """绑定 FastAPI 实例（在 app 创建后调用一次）"""
    global _app
    _app = app


def remount_diaries():
    """将 /diaries 静态路由重新挂载到 settings.md_storage_dir 指向的目录"""
    from config import settings

    if _app is None:
        return

    # 确保目录存在，避免 StaticFiles 构造时抛错
    os.makedirs(settings.md_storage_dir, exist_ok=True)

    # 移除旧的 /diaries 挂载
    _app.routes[:] = [
        r for r in _app.routes if getattr(r, "path", None) != "/diaries"
    ]
    _app.mount(
        "/diaries",
        StaticFiles(directory=settings.md_storage_dir),
        name="diaries",
    )
