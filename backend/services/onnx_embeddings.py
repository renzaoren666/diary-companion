"""Local BGE CLS embeddings using ONNX Runtime in the desktop distribution."""
import os
from functools import lru_cache

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


@lru_cache(maxsize=1)
def _runtime():
    root = os.environ["DIARY_EMBEDDING_DIR"]
    tokenizer = Tokenizer.from_file(os.path.join(root, "tokenizer.json"))
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(4, os.cpu_count() or 1)
    session = ort.InferenceSession(
        os.path.join(root, "model.onnx"), sess_options=options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def encode(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    tokenizer, session = _runtime()
    results = []
    for start in range(0, len(texts), 16):
        batch = tokenizer.encode_batch(texts[start:start + 16])
        inputs = {
            "input_ids": np.asarray([x.ids for x in batch], dtype=np.int64),
            "attention_mask": np.asarray([x.attention_mask for x in batch], dtype=np.int64),
            "token_type_ids": np.asarray([x.type_ids for x in batch], dtype=np.int64),
        }
        output = session.run(None, {i.name: inputs[i.name] for i in session.get_inputs()})[0]
        cls = output[:, 0, :]
        cls = cls / np.maximum(np.linalg.norm(cls, axis=1, keepdims=True), 1e-12)
        results.extend(cls.tolist())
    return results
