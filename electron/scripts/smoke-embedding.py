"""Exercise the bundled backend and ONNX index using an isolated temporary database."""
import json
import argparse
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.request

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("--resources", type=Path, default=root / "dist/electron/win-unpacked/resources")
args = parser.parse_args()
resources = args.resources.resolve()
executable = resources / "backend" / ("diary-backend.exe" if os.name == "nt" else "diary-backend")
with tempfile.TemporaryDirectory(dir=root / "build") as tmp:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    env = {
        **os.environ,
        "DIARY_PORT": str(port),
        "DIARY_DATA_DIR": tmp,
        "DIARY_MD_STORAGE_DIR": str(Path(tmp) / "diaries"),
        "DIARY_EMBEDDING_DIR": str(resources / "models/embedding-onnx"),
        "DIARY_FRONTEND_DIST": str(resources / "frontend/dist"),
    }
    with open(Path(tmp) / "backend.log", "w", encoding="utf-8") as log:
        process = subprocess.Popen(
            [str(executable)], env=env,
            stdout=log, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        try:
            base = f"http://127.0.0.1:{port}"
            for _ in range(120):
                try:
                    urllib.request.urlopen(base + "/api/health", timeout=1).close()
                    break
                except OSError:
                    if process.poll() is not None:
                        raise RuntimeError("Bundled backend exited")
                    time.sleep(0.5)
            else:
                raise RuntimeError("Backend startup timed out")
            request = urllib.request.Request(
                base + "/api/diaries",
                data=json.dumps({"date": "2026-01-01", "content": "Reading books today"}).encode(),
                headers={"Content-Type": "application/json"}, method="POST",
            )
            with urllib.request.urlopen(request, timeout=30) as response:
                diary_id = json.load(response)["id"]
            import sqlite3
            import sqlite_vec
            connection = sqlite3.connect(str(Path(tmp) / "diary.db"))
            try:
                connection.enable_load_extension(True)
                sqlite_vec.load(connection)
                for _ in range(120):
                    try:
                        count = connection.execute(
                            "SELECT COUNT(*) FROM diary_embeddings WHERE diary_id = ?", (diary_id,)
                        ).fetchone()[0]
                    except sqlite3.OperationalError:
                        count = 0
                    if count:
                        print("Bundled ONNX embedding index passed")
                        break
                    time.sleep(0.5)
                else:
                    raise RuntimeError("Embedding index was not created")
            finally:
                connection.close()
        finally:
            process.terminate()
            process.wait(timeout=15)
