"""Download the BGE snapshot to the cache used by export-embedding.py."""
from pathlib import Path

from huggingface_hub import snapshot_download

root = Path(__file__).resolve().parents[2]
cache = root / "electron/resources/models/huggingface/hub"
snapshot = snapshot_download(
    "BAAI/bge-small-zh-v1.5",
    cache_dir=str(cache),
    allow_patterns=["*.json", "*.safetensors", "vocab.txt", "1_Pooling/*"],
)
print(f"Model snapshot ready: {snapshot}")
