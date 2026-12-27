# 日记陪伴 · Diary Companion

本地优先的中文日记工具，支持 Markdown 日记、AI 分析和可追溯的长期记忆。

<img src="docs/screenshots/04-analysis.png" alt="AI 日记分析" width="860">

## 功能

- **写日记**：新建、编辑、导入 Markdown，支持与日记文件夹同步。
- **AI 分析**：生成关键词、洞察、建议与安慰。
- **AI 对话**：流式聊天，可检索历史日记并读取相关内容。
- **全局记忆**：自动提取或手动管理长期记忆，查看来源、版本、周/月摘要与画像。
- **本地存储**：日记保存为 Markdown，分析、对话与记忆保存在 SQLite。

| 日记编辑 | AI 对话 |
|---|---|
| <img src="docs/screenshots/02-editor.png" width="420"> | <img src="docs/screenshots/06-chat.png" width="420"> |

## 记忆框架

```mermaid
flowchart TD
  D["日记"] --> A["AI 分析"]
  A --> E["后台提取与去重"]
  E --> M[("长期记忆")]
  H["手动管理"] --> M
  D --> S["周 / 月摘要"]
  A --> S
  S --> P["个人画像"]
  M --> P
  M --> C["聊天上下文"]
  S --> C
  P --> C
  M --> A
```

分析完成后，系统在后台尝试提取稳定信息并更新摘要与画像。最多启用 20 条长期记忆，超出的自动提取项默认停用。分析和聊天按相关性选取记忆，聊天还可匹配未过期的摘要。可在「全局记忆」中管理记忆、查看来源和刷新摘要。

## 快速开始

需要 Python 3.11+、Node.js 20.19+（或符合 Vite 8 要求的版本）及兼容 OpenAI Chat Completions 的模型服务。

```powershell
git clone https://github.com/renzaoren666/diary-companion.git
cd diary-companion
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```

在两个终端分别启动后端和前端。

```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn main:app --port 8000 --reload
```

```powershell
cd frontend
npm ci
npm run dev
```

打开 [localhost:5173](http://localhost:5173)，在「设置 → API 设置」填写服务地址、模型和 API Key。本机 Ollama / LM Studio 可留空 Key。Windows 也可使用 `start.bat`。

macOS / Linux 使用 `python3 -m venv .venv` 和 `source .venv/bin/activate` 创建并激活环境，后端启动命令中的 Python 路径改为 `../.venv/bin/python`。

### 语义检索

历史日记检索使用本地 BGE 模型。首次使用需准备模型缓存，否则语义检索会降级。可在已激活的虚拟环境中下载一次。

```bash
python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('BAAI/bge-small-zh-v1.5')"
```

### 桌面版

Electron 目前为验证版，支持 Windows 打包，已添加 macOS Apple Silicon 的 Actions 构建配置。运行与打包步骤见 [electron/README.md](electron/README.md)。桌面版使用独立的用户数据目录。

## 配置与数据

默认日记目录为 `diaries/`，数据库为 `data/diary.db`。日记目录和模型服务可在设置中修改。也可通过 `.env` 配置 `DIARY_DEEPSEEK_API_KEY`、`DIARY_DEEPSEEK_BASE_URL`、`DIARY_DEEPSEEK_MODEL`、`DIARY_DATA_DIR` 和 `DIARY_MD_STORAGE_DIR`。

AI 分析和聊天会将相关内容发送到配置的模型服务。自动记忆提取与摘要更新也会调用该服务。

## 技术栈

React · TypeScript · Vite · Tailwind CSS · FastAPI · SQLite · sqlite-vec · sentence-transformers

后端启动后，访问 [API 文档](http://127.0.0.1:8000/docs) 查看接口。

## 开发

- 前端构建在 `frontend/` 下运行 `npm run build`。
- 后端测试见 `backend/tests/`。
- 项目说明见 [HANDOFF.md](HANDOFF.md)，跨平台问题见 [兼容性问题.md](兼容性问题.md)。

## 许可证

本项目采用 [MITNC-1.0](LICENSE)。该许可证基于 MIT 风格条款，对 Anthropic 及其相关主体设置例外，具体范围以许可证原文为准。它不属于 OSI 批准的开源许可证。
