"""Export the cached BGE model for the lightweight desktop runtime."""
import os
from pathlib import Path
import shutil

import torch
from transformers import AutoModel

root = Path(__file__).resolve().parents[2]
cache = root / "electron/resources/models/huggingface/hub/models--BAAI--bge-small-zh-v1.5"
revision = (cache / "refs/main").read_text(encoding="utf-8").strip()
snapshot = cache / "snapshots" / revision
output = root / "electron/resources/models/embedding-onnx"
output.mkdir(parents=True, exist_ok=True)
model = AutoModel.from_pretrained(str(snapshot), local_files_only=True, attn_implementation="eager").eval()


class Encoder(torch.nn.Module):
    def __init__(self, encoder):
        super().__init__()
        self.encoder = encoder

    def forward(self, input_ids, attention_mask, token_type_ids):
        return self.encoder(
            input_ids=input_ids, attention_mask=attention_mask, token_type_ids=token_type_ids
        ).last_hidden_state


sample = torch.ones((1, 8), dtype=torch.long)
with torch.no_grad():
    torch.onnx.export(
        Encoder(model), (sample, sample, torch.zeros_like(sample)), str(output / "model.onnx"),
        input_names=["input_ids", "attention_mask", "token_type_ids"],
        output_names=["last_hidden_state"], opset_version=17, dynamo=False,
        dynamic_axes={name: {0: "batch", 1: "sequence"} for name in
                      ["input_ids", "attention_mask", "token_type_ids", "last_hidden_state"]},
    )
shutil.copyfile(snapshot / "tokenizer.json", output / "tokenizer.json")
print(f"Exported ONNX embedding model to {output}")
