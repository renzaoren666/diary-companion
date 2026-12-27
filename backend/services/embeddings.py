"""
本地 Embedding 模型加载与向量搜索服务。

使用 BAAI/bge-small-zh-v1.5 模型（24M 参数，384 维），
CPU 推理，无需 GPU，内存占用 ~200MB。
"""
import os
import struct
import sqlite3
import asyncio
from functools import lru_cache

MODEL_NAME = "BAAI/bge-small-zh-v1.5"
VECTOR_DIM = 512  # bge-small-zh 输出 512 维（非 384）

# 国内 HuggingFace 镜像，避免连接超时
os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")


@lru_cache(maxsize=1)
def _get_model():
    """懒加载模型，全局只加载一次。离线模式优先使用本地缓存。"""
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(
        MODEL_NAME,
        local_files_only=True,
    )


def embed_text(text: str) -> list[float]:
    """单条文本编码"""
    if os.environ.get("DIARY_EMBEDDING_DIR"):
        from services.onnx_embeddings import encode
        return encode([text])[0]
    model = _get_model()
    embedding = model.encode(text, normalize_embeddings=True)
    return embedding.tolist()


def embed_texts(texts: list[str]) -> list[list[float]]:
    """批量编码"""
    if os.environ.get("DIARY_EMBEDDING_DIR"):
        from services.onnx_embeddings import encode
        return encode(texts)
    model = _get_model()
    embeddings = model.encode(texts, normalize_embeddings=True)
    return embeddings.tolist()


def serialize_vector(vec: list[float]) -> bytes:
    """将 float 列表序列化为 sqlite-vec 兼容的二进制格式"""
    return struct.pack(f"{len(vec)}f", *vec)


def get_vec_db(db_path: str) -> sqlite3.Connection:
    """获取支持 sqlite-vec 的同步连接"""
    import sqlite_vec
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.enable_load_extension(True)
    sqlite_vec.load(conn)
    conn.enable_load_extension(False)
    return conn


async def index_diary(db_path: str, diary_id: int, content: str):
    """为一篇日记生成 embedding 并写入向量表（在线程池中执行）"""
    vec = await asyncio.to_thread(embed_text, content)

    def _do():
        conn = get_vec_db(db_path)
        try:
            # 先删除旧索引
            conn.execute(
                "DELETE FROM diary_embeddings WHERE diary_id = ?",
                (diary_id,),
            )
            # 插入新索引
            conn.execute(
                "INSERT INTO diary_embeddings (diary_id, embedding) VALUES (?, ?)",
                (diary_id, serialize_vector(vec)),
            )
            conn.commit()
        finally:
            conn.close()

    await asyncio.to_thread(_do)


async def delete_diary_index(db_path: str, diary_id: int):
    """删除日记的向量索引"""
    def _do():
        conn = get_vec_db(db_path)
        try:
            conn.execute(
                "DELETE FROM diary_embeddings WHERE diary_id = ?",
                (diary_id,),
            )
            conn.commit()
        finally:
            conn.close()

    await asyncio.to_thread(_do)


async def search_similar(
    db_path: str, query: str, limit: int = 5
) -> list[dict]:
    """语义搜索最相似的日记，返回 diary_id + distance"""
    query_vec = await asyncio.to_thread(embed_text, query)
    serialized = serialize_vector(query_vec)

    def _do():
        conn = get_vec_db(db_path)
        try:
            # sqlite-vec 使用 vec0 表的内置 KNN 查询
            rows = conn.execute(
                """SELECT
                       diary_embeddings.diary_id,
                       vec_distance_cosine(diary_embeddings.embedding, ?) AS distance
                   FROM diary_embeddings
                   ORDER BY distance ASC
                   LIMIT ?""",
                (serialized, limit),
            ).fetchall()
            return [{"diary_id": r["diary_id"], "distance": r["distance"]} for r in rows]
        finally:
            conn.close()

    return await asyncio.to_thread(_do)


async def count_indexed(db_path: str) -> int:
    """返回已索引的日记数量"""
    def _do():
        conn = get_vec_db(db_path)
        try:
            row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM diary_embeddings"
            ).fetchone()
            return row["cnt"]
        finally:
            conn.close()

    return await asyncio.to_thread(_do)


async def get_indexed_diary_ids(db_path: str) -> set[int]:
    """返回所有已索引的日记 ID 集合"""
    def _do():
        conn = get_vec_db(db_path)
        try:
            rows = conn.execute(
                "SELECT diary_id FROM diary_embeddings"
            ).fetchall()
            return {r["diary_id"] for r in rows}
        finally:
            conn.close()

    return await asyncio.to_thread(_do)
