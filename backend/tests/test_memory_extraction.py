import json
import os
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from config import settings
from database import get_db, init_db
from services.memory_extraction import extract_memories


class ExtractionTests(unittest.IsolatedAsyncioTestCase):
    async def test_automatic_save_and_repeat(self):
        previous = settings.db_path
        with tempfile.TemporaryDirectory() as folder:
            try:
                settings.db_path = os.path.join(folder, "test.db")
                await init_db()
                db = await get_db()
                try:
                    await db.execute("INSERT INTO diaries (content, date) VALUES ('I enjoy reading', '2026-01-01')")
                    await db.execute("INSERT INTO analyses (diary_id) VALUES (1)")
                    await db.commit()
                finally:
                    await db.close()
                response = json.dumps([
                    {"content": "Enjoys reading", "category": "偏好"},
                    {"content": "Enjoys reading!", "category": "偏好"},
                ])
                with patch("services.memory_extraction.chat", new_callable=AsyncMock, return_value=response) as chat, \
                     patch("services.memory_extraction.semantic_duplicates", new_callable=AsyncMock, return_value={}):
                    self.assertEqual((await extract_memories(1))["added"], 1)
                    self.assertTrue((await extract_memories(1))["already_processed"])
                    self.assertEqual(chat.await_count, 1)
                db = await get_db()
                try:
                    cursor = await db.execute("SELECT source, source_diary_id, enabled FROM memories")
                    self.assertEqual(tuple(await cursor.fetchone()), ("ai", 1, 1))
                finally:
                    await db.close()
            finally:
                settings.db_path = previous
