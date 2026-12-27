import os
import tempfile
import unittest

from config import settings
from database import get_db, init_db
from routers.analyze import pending_analysis


class PendingAnalysisTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_unanalyzed_diaries(self):
        previous = settings.db_path
        with tempfile.TemporaryDirectory() as folder:
            try:
                settings.db_path = os.path.join(folder, "test.db")
                await init_db()
                db = await get_db()
                try:
                    await db.execute("INSERT INTO diaries (content, date) VALUES ('a', '2026-01-01')")
                    await db.execute("INSERT INTO diaries (content, date) VALUES ('b', '2026-01-02')")
                    await db.execute("INSERT INTO analyses (diary_id) VALUES (1)")
                    await db.commit()
                finally:
                    await db.close()
                rows = await pending_analysis()
                self.assertEqual([row["id"] for row in rows], [2])
            finally:
                settings.db_path = previous
