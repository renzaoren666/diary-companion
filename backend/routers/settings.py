import os
from fastapi import APIRouter
from database import get_db
from models import SettingsUpdate
from config import settings as app_settings
from static_mount import remount_diaries

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("")
async def get_settings():
    db = await get_db()
    try:
        cursor = await db.execute("SELECT key, value FROM settings")
        rows = await cursor.fetchall()
        result = {}
        for row in rows:
            result[row[0]] = row[1]
        result["deepseek_model"] = app_settings.deepseek_model
        result["has_api_key"] = bool(app_settings.deepseek_api_key or result.get("deepseek_api_key"))
        # 返回当前生效的日记存储目录（未自定义时返回默认目录）
        result.setdefault("md_storage_dir", app_settings.md_storage_dir)
        return result
    finally:
        await db.close()


@router.put("")
async def update_settings(body: SettingsUpdate):
    db = await get_db()
    try:
        if body.deepseek_api_key:
            await db.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                ("deepseek_api_key", body.deepseek_api_key),
            )
            app_settings.deepseek_api_key = body.deepseek_api_key
            await db.commit()

        if body.md_storage_dir:
            # 规范化路径：展开用户目录 ~ 并转为绝对路径
            new_dir = os.path.abspath(os.path.expanduser(body.md_storage_dir))
            os.makedirs(new_dir, exist_ok=True)
            await db.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                ("md_storage_dir", new_dir),
            )
            app_settings.md_storage_dir = new_dir
            await db.commit()
            # 重新挂载 /diaries 静态目录到新位置
            remount_diaries()

        return {"ok": True}
    finally:
        await db.close()
