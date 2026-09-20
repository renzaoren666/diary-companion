import os
import re
import asyncio
from pathlib import Path
from fastapi import APIRouter, UploadFile, File, HTTPException
from database import get_db
from config import settings
from models import MdFileResponse
from services.title_extractor import extract_title
from services.embeddings import index_diary, delete_diary_index

router = APIRouter(prefix="/api", tags=["md-files"])

ALLOWED_EXTENSIONS = {".md", ".markdown", ".txt"}


def safe_filename(original: str) -> str:
    """生成唯一文件名，避免冲突和路径穿越"""
    name = os.path.basename(original)
    stem, ext = os.path.splitext(name)
    # 过滤路径穿越字符
    stem = stem.replace("/", "_").replace("\\", "_").replace("..", "_")
    if not stem:
        stem = "untitled"
    return f"{stem}{ext}"


@router.post("/upload-md")
async def upload_md(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="文件名不能为空")

    # 校验后缀
    _, ext = os.path.splitext(file.filename)
    if ext.lower() not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"仅支持 {', '.join(ALLOWED_EXTENSIONS)} 文件格式")

    # 确保存储目录存在
    os.makedirs(settings.md_storage_dir, exist_ok=True)

    # 保存文件
    filename = safe_filename(file.filename)
    stored_path = os.path.join(settings.md_storage_dir, filename)

    content_bytes = await file.read()
    file_size = len(content_bytes)

    with open(stored_path, "wb") as f:
        f.write(content_bytes)

    # 解码文本内容（用于创建日记记录）
    try:
        content_text = content_bytes.decode("utf-8")
    except UnicodeDecodeError:
        try:
            content_text = content_bytes.decode("gbk")
        except UnicodeDecodeError:
            content_text = content_bytes.decode("utf-8", errors="replace")

    db = await get_db()
    try:
        # 日期：文件名开头的 YYYY-MM-DD 优先，否则上传当天
        # 标题：文件名去掉日期前缀后的部分
        date_str, title = _resolve_date_and_title(file.filename, content=content_text)

        # 创建日记记录
        cursor = await db.execute(
            "INSERT INTO diaries (content, date, source_path, title) VALUES (?, ?, ?, ?)",
            (content_text[:10000], date_str, stored_path, title),
        )
        await db.commit()
        diary_id = cursor.lastrowid

        # 记录 md_files 关联
        await db.execute(
            """INSERT INTO md_files (diary_id, filename, original_name, stored_path, file_size)
               VALUES (?, ?, ?, ?, ?)""",
            (diary_id, filename, file.filename, stored_path, file_size),
        )
        await db.commit()

        return {
            "ok": True,
            "diary_id": diary_id,
            "filename": filename,
            "original_name": file.filename,
            "file_size": file_size,
        }
    finally:
        await db.close()


def _extract_date_from_filename(filename: str) -> str | None:
    """尝试从文件名开头的 YYYY-MM-DD 提取日期，无法解析返回 None"""
    from datetime import date as DateType

    match = re.match(r"(\d{4})-(\d{2})-(\d{2})", os.path.basename(filename))
    if match:
        try:
            return DateType(int(match[1]), int(match[2]), int(match[3])).isoformat()
        except ValueError:
            pass
    return None


def _title_from_filename(original_name: str) -> str | None:
    """从文件名提取标题：去掉扩展名，去掉开头的 YYYY-MM-DD 和分隔符"""
    name = os.path.basename(original_name)
    stem, _ = os.path.splitext(name)
    # 去掉 YYYY-MM-DD 前缀及后面的 -_ 分隔符
    cleaned = re.sub(r"^\d{4}-\d{2}-\d{2}[-_\s]*", "", stem)
    if cleaned:
        return cleaned
    return None


def _resolve_date_and_title(
    filename: str, path: str | None = None, content: str | None = None
) -> tuple[str, str]:
    """
    统一的「文件名 → (日期, 标题)」解析规则，上传 / 扫描 / 同步三处共用：

    - 日期：文件名开头的 YYYY-MM-DD 优先；没有则回退文件创建时间（未给 path 时用今天）
    - 标题：文件名去掉日期前缀后的部分 → 正文里的一级标题 → 文件名本身
    """
    from datetime import date as DateType
    from datetime import datetime

    date_str = _extract_date_from_filename(filename)
    if date_str is None:
        if path and os.path.exists(path):
            date_str = datetime.fromtimestamp(os.path.getctime(path)).strftime("%Y-%m-%d")
        else:
            date_str = DateType.today().isoformat()

    title = _title_from_filename(filename)
    if not title and content:
        title = extract_title(content)
    if not title:
        title = os.path.splitext(os.path.basename(filename))[0]
    return date_str, title


@router.post("/scan-diaries")
async def scan_diaries_folder():
    """
    扫描 diaries/ 文件夹中尚未导入的 .md 文件，自动创建日记记录。
    已通过 source_path 匹配的文件会被跳过，不会重复导入。
    """
    if not os.path.isdir(settings.md_storage_dir):
        return {"ok": True, "imported": 0, "skipped": 0, "message": "diaries 目录不存在"}

    files = sorted(os.listdir(settings.md_storage_dir))
    md_files = [f for f in files if os.path.splitext(f)[1].lower() in ALLOWED_EXTENSIONS]

    db = await get_db()
    imported = 0
    skipped = 0
    try:
        # 查出现有日记的 source_path，用于去重
        cursor = await db.execute(
            "SELECT id, source_path FROM diaries WHERE source_path IS NOT NULL"
        )
        existing = {row[1]: row[0] for row in await cursor.fetchall()}

        for fname in md_files:
            stored_path = os.path.join(settings.md_storage_dir, fname)
            # 规范化路径比较，兼容 Windows / Unix
            norm = os.path.normpath(stored_path)
            already = any(
                os.path.normpath(ep) == norm for ep in existing.keys()
            )
            if already:
                skipped += 1
                continue

            # 读取文件
            try:
                with open(stored_path, "r", encoding="utf-8") as f:
                    content_text = f.read()
            except UnicodeDecodeError:
                with open(stored_path, "r", encoding="gbk") as f:
                    content_text = f.read()

            if not content_text.strip():
                skipped += 1
                continue

            file_size = os.path.getsize(stored_path)

            # 日期：文件名前缀 YYYY-MM-DD 优先，否则文件创建时间
            # 标题：文件名去掉日期前缀后的部分
            date_str, title = _resolve_date_and_title(fname, stored_path, content_text)

            cursor = await db.execute(
                "INSERT INTO diaries (content, date, source_path, title) VALUES (?, ?, ?, ?)",
                (content_text[:10000], date_str, stored_path, title),
            )
            diary_id = cursor.lastrowid

            # 记录 md_files
            await db.execute(
                """INSERT INTO md_files (diary_id, filename, original_name, stored_path, file_size)
                   VALUES (?, ?, ?, ?, ?)""",
                (diary_id, fname, fname, stored_path, file_size),
            )
            imported += 1

        await db.commit()
        return {"ok": True, "imported": imported, "skipped": skipped,
                "message": f"成功导入 {imported} 篇，跳过 {skipped} 篇（已存在或为空）"}
    finally:
        await db.close()


def _read_text_file(path: str) -> str:
    """读取文本文件，兼容 utf-8 / gbk 编码"""
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    except UnicodeDecodeError:
        with open(path, "r", encoding="gbk") as f:
            return f.read()


@router.post("/sync-diaries")
async def sync_diaries_folder():
    """
    完整同步：让日记列表与 diaries/ 文件夹完全一致（以文件夹为数据源）。
    - 新增：文件夹中未导入的 .md 文件 → 创建日记记录
    - 更新：文件 mtime 新于库记录且内容不同 → 以文件内容更新日记
    - 删除：库记录对应文件已不在文件夹中 → 删除日记（级联删除分析/聊天）
    返回各项统计；对新增/更新重建向量索引，对删除清理索引。
    """
    from datetime import datetime, timezone

    if not os.path.isdir(settings.md_storage_dir):
        return {"ok": True, "imported": 0, "updated": 0, "deleted": 0, "skipped": 0,
                "message": "diaries 目录不存在"}

    db = await get_db()
    imported = updated = deleted = skipped = 0
    try:
        # 现有带源文件的日记：normpath(source_path) -> 记录
        cursor = await db.execute(
            "SELECT id, source_path, content, updated_at FROM diaries WHERE source_path IS NOT NULL"
        )
        rows = await cursor.fetchall()
        by_path: dict[str, dict] = {}
        for r in rows:
            by_path[os.path.normpath(r[1])] = {
                "id": r[0], "content": r[2], "updated_at": r[3],
            }
        seen = set()

        files = sorted(os.listdir(settings.md_storage_dir))
        for fname in files:
            if os.path.splitext(fname)[1].lower() not in ALLOWED_EXTENSIONS:
                continue
            stored_path = os.path.join(settings.md_storage_dir, fname)
            norm = os.path.normpath(stored_path)
            seen.add(norm)
            rec = by_path.get(norm)

            content_text = _read_text_file(stored_path)
            if not content_text.strip():
                skipped += 1
                continue
            file_size = os.path.getsize(stored_path)
            file_mtime = os.path.getmtime(stored_path)

            if rec is None:
                # ---- 新增导入 ----
                # 日期：文件名前缀 YYYY-MM-DD 优先，否则文件创建时间
                # 标题：文件名去掉日期前缀后的部分
                date_str, title = _resolve_date_and_title(fname, stored_path, content_text)
                cursor = await db.execute(
                    "INSERT INTO diaries (content, date, source_path, title) VALUES (?, ?, ?, ?)",
                    (content_text[:10000], date_str, stored_path, title),
                )
                diary_id = cursor.lastrowid
                await db.execute(
                    """INSERT INTO md_files (diary_id, filename, original_name, stored_path, file_size)
                       VALUES (?, ?, ?, ?, ?)""",
                    (diary_id, fname, fname, stored_path, file_size),
                )
                imported += 1
                asyncio.create_task(index_diary(settings.db_path, diary_id, content_text))
                continue

            # ---- 判断是否需更新：文件比库记录新 且 内容不同 ----
            try:
                db_ts = datetime.fromisoformat(rec["updated_at"].replace(" ", "T") + "+00:00")
            except (ValueError, TypeError):
                db_ts = None
            file_ts = datetime.fromtimestamp(file_mtime, tz=timezone.utc)
            content = content_text[:10000]
            if (db_ts is None or file_ts > db_ts) and content != rec["content"]:
                await db.execute(
                    "UPDATE diaries SET content = ?, updated_at = datetime('now') WHERE id = ?",
                    (content, rec["id"]),
                )
                await db.execute(
                    "UPDATE md_files SET file_size = ? WHERE diary_id = ?",
                    (file_size, rec["id"]),
                )
                updated += 1
                asyncio.create_task(index_diary(settings.db_path, rec["id"], content))
            else:
                skipped += 1

        # ---- 删除：库记录存在但文件已不在文件夹 ----
        for norm, rec in by_path.items():
            if norm not in seen:
                await db.execute("DELETE FROM diaries WHERE id = ?", (rec["id"],))
                deleted += 1
                asyncio.create_task(delete_diary_index(settings.db_path, rec["id"]))

        await db.commit()
        return {"ok": True, "imported": imported, "updated": updated, "deleted": deleted,
                "skipped": skipped,
                "message": f"同步完成：新增 {imported}，更新 {updated}，删除 {deleted}，跳过 {skipped}"}
    finally:
        await db.close()


@router.post("/refresh-diary/{diary_id}")
async def refresh_diary_from_file(diary_id: int):
    """用源 md 文件的最新内容覆盖数据库记录"""
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT source_path FROM diaries WHERE id = ?", (diary_id,)
        )
        row = await cursor.fetchone()
        if not row or not row[0]:
            raise HTTPException(status_code=400, detail="该日记没有关联的 md 文件")

        source_path = row[0]
        if not os.path.exists(source_path):
            raise HTTPException(status_code=404, detail="源文件已被删除")

        try:
            with open(source_path, "r", encoding="utf-8") as f:
                content_text = f.read()
        except UnicodeDecodeError:
            with open(source_path, "r", encoding="gbk") as f:
                content_text = f.read()

        title = extract_title(content_text)

        await db.execute(
            "UPDATE diaries SET content = ?, title = ?, updated_at = datetime('now') WHERE id = ?",
            (content_text[:10000], title, diary_id),
        )
        await db.commit()

        return {"ok": True, "diary_id": diary_id, "title": title,
                "message": "已从文件刷新内容"}
    finally:
        await db.close()


@router.get("/md-files", response_model=list[MdFileResponse])
async def list_md_files():
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT id, diary_id, filename, original_name, file_size, created_at FROM md_files ORDER BY id DESC"
        )
        rows = await cursor.fetchall()
        return [dict(row) for row in rows]
    finally:
        await db.close()


@router.get("/md-files/{file_id}")
async def get_md_content(file_id: int):
    """返回指定 md 文件的文本内容"""
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT stored_path, original_name FROM md_files WHERE id = ?", (file_id,)
        )
        row = await cursor.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="文件不存在")

        stored_path = row[0]
        if not os.path.exists(stored_path):
            raise HTTPException(status_code=404, detail="文件已被删除")

        with open(stored_path, "r", encoding="utf-8") as f:
            content = f.read()

        return {"id": file_id, "original_name": row[1], "content": content}
    finally:
        await db.close()
