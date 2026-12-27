import os
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from config import settings
from database import init_db
from routers.memories import (
    MemoryInput, MemoryUpdate, create_memory, delete_memory, update_memory,
)
from services.memory import memory_context
from services.analyzer import analyze_diary


class MemoryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.previous_path = settings.db_path
        settings.db_path = os.path.join(self.folder.name, "test.db")
        await init_db()

    async def asyncTearDown(self):
        settings.db_path = self.previous_path
        self.folder.cleanup()

    async def test_lifecycle_and_analysis(self):
        self.assertEqual(await memory_context(), "")
        item = await create_memory(MemoryInput(content="  Reading  ", category="偏好", pinned=True))
        self.assertEqual(item["content"], "Reading")
        with patch("services.analyzer.chat", new_callable=AsyncMock, return_value="") as chat:
            await analyze_diary("Reading today")
            self.assertIn("Reading", chat.await_args.args[0][0]["content"])
            await update_memory(item["id"], MemoryUpdate(enabled=False))
            await analyze_diary("Reading today")
            self.assertNotIn("Reading", chat.await_args.args[0][0]["content"])
        await update_memory(item["id"], MemoryUpdate(enabled=True, content="History"))
        self.assertIn("History", await memory_context())
        await delete_memory(item["id"])
        self.assertEqual(await memory_context(), "")

    async def test_limits_and_order(self):
        for i in range(20):
            await create_memory(MemoryInput(content=f"entry {i}"))
        with self.assertRaises(HTTPException):
            await create_memory(MemoryInput(content="extra"))
        item = await create_memory(MemoryInput(content="pinned", enabled=False, pinned=True))
        with self.assertRaises(HTTPException):
            await update_memory(item["id"], MemoryUpdate(enabled=True))
        context = await memory_context()
        self.assertLessEqual(context.count('"content"'), 10)
        self.assertNotIn("pinned", context)
        with self.assertRaises(ValueError):
            MemoryInput(content="   ")
        with self.assertRaises(ValueError):
            MemoryInput(content="x" * 201)
