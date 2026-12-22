import os
from fastapi import APIRouter, HTTPException
from database import get_db
from models import SettingsUpdate
from config import settings as app_settings
from static_mount import remount_diaries
from services.llm import is_llm_ready, key_required, test_connection

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _public_settings(result: dict) -> dict:
    """返回给前端的设置：绝不包含明文 API Key，只给状态标记。"""
    result.pop("deepseek_api_key", None)
    result.pop("deepseek_base_url", None)
    result.pop("deepseek_model", None)
    result["model"] = app_settings.deepseek_model
    result["deepseek_model"] = app_settings.deepseek_model
    result["base_url"] = app_settings.deepseek_base_url
    result["deepseek_base_url"] = app_settings.deepseek_base_url
    result["has_api_key"] = bool((app_settings.deepseek_api_key or "").strip())
    result["key_required"] = key_required()
    result["ai_ready"] = is_llm_ready()
    result.setdefault("md_storage_dir", app_settings.md_storage_dir)
    return result


@router.get("")
async def get_settings():
    db = await get_db()
    try:
        cursor = await db.execute("SELECT key, value FROM settings")
        rows = await cursor.fetchall()
        result = {row[0]: row[1] for row in rows}
        return _public_settings(result)
    finally:
        await db.close()


@router.put("")
async def update_settings(body: SettingsUpdate):
    db = await get_db()
    try:
        changed = False

        if body.deepseek_api_key and body.deepseek_api_key.strip():
            key = body.deepseek_api_key.strip()
            await db.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                ("deepseek_api_key", key),
            )
            app_settings.deepseek_api_key = key
            changed = True

        if body.deepseek_model is not None and body.deepseek_model.strip():
            model = body.deepseek_model.strip()
            if len(model) > 200:
                raise HTTPException(status_code=400, detail="模型名称过长")
            await db.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                ("deepseek_model", model),
            )
            app_settings.deepseek_model = model
            changed = True

        if body.deepseek_base_url is not None and body.deepseek_base_url.strip():
            url = body.deepseek_base_url.strip().rstrip("/")
            if not (url.startswith("http://") or url.startswith("https://")):
                raise HTTPException(status_code=400, detail="Base URL 需以 http:// 或 https:// 开头")
            await db.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                ("deepseek_base_url", url),
            )
            app_settings.deepseek_base_url = url
            changed = True

        if changed:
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


@router.post("/test")
async def test_settings_connection():
    """使用当前已保存的配置发起一次最小 AI 请求。失败时由全局 LLMError 处理器返回友好 detail + code。"""
    reply = await test_connection()
    return {
        "ok": True,
        "message": "连接成功，模型可用",
        "model": app_settings.deepseek_model,
        "reply": (reply or "").strip()[:80],
    }
