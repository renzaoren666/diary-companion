from fastapi import APIRouter
from database import get_db
from models import SettingsUpdate
from config import settings as app_settings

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
        return {"ok": True}
    finally:
        await db.close()
