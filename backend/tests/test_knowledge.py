import os
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from config import settings
from database import get_db, init_db
from services.knowledge import period_for, refresh_summary


class KnowledgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_incremental_and_deletion(self):
        previous = settings.db_path
        with tempfile.TemporaryDirectory() as folder:
            try:
                settings.db_path = os.path.join(folder, "test.db")
                await init_db()
                self.assertEqual(period_for("2026-01-01", "weekly"), "2026-W01")
                db = await get_db()
                try:
                    await db.execute("INSERT INTO diaries (date, content) VALUES ('2026-01-01', 'First')")
                    await db.commit()
                finally:
                    await db.close()
                with patch("services.knowledge.chat", new_callable=AsyncMock, return_value="Summary") as chat:
                    first = await refresh_summary("weekly", "2026-W01")
                    self.assertTrue(first["changed"])
                    self.assertFalse((await refresh_summary("weekly", "2026-W01"))["changed"])
                    self.assertEqual(chat.await_count, 1)
                    db = await get_db()
                    try:
                        await db.execute("INSERT INTO diaries (date, content) VALUES ('2026-01-02', 'Second')")
                        await db.commit()
                    finally:
                        await db.close()
                    await refresh_summary("weekly", "2026-W01")
                    material = chat.await_args.args[0][1]["content"]
                    self.assertIn("previous_summary", material)
                    self.assertIn("Second", material)
                db = await get_db()
                try:
                    await db.execute("DELETE FROM diaries WHERE id = 1")
                    await db.commit()
                    cursor = await db.execute("SELECT COUNT(*) FROM knowledge_summaries")
                    self.assertEqual((await cursor.fetchone())[0], 0)
                finally:
                    await db.close()
            finally:
                settings.db_path = previous
