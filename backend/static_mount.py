"""管理 /diaries 静态资源挂载，支持在运行时切换日记存储目录。

main.py 创建 app 后调用 set_app(app) 并 remount_diaries()；
当用户在设置中修改日记文件夹后，routers/settings.py 调用 remount_diaries()
重新挂载到新目录。
"""
import os
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from starlette.routing import Mount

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

    # 移除旧的 /diaries 挂载，并保留它原来的位置（首次则插到前端兜底路由之前），
    # 否则后挂载的 /diaries 会被 "/" 下的前端兜底路由抢先匹配。
    kept = []
    insert_at = None
    for r in _app.routes:
        if getattr(r, "path", None) == "/diaries":
            if insert_at is None:
                insert_at = len(kept)
        else:
            kept.append(r)

    if insert_at is None:
        insert_at = len(kept)
        for i, r in enumerate(kept):
            if getattr(r, "path", None) == "/{full_path:path}":
                insert_at = i
                break

    diary_mount = Mount(
        "/diaries",
        app=StaticFiles(directory=settings.md_storage_dir),
        name="diaries",
    )
    kept.insert(insert_at, diary_mount)
    _app.routes[:] = kept
