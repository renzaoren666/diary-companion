 # Diary Companion — Handoff 文档

> 最后一次全面梳理：2026-07-31。交接给后续开发者 / AI 会话前请通读。
> 如果你是被交接的 Claude 会话，先读这份文档再动手；动手前请用工具核验文档中提到的文件/接口是否仍存在（代码可能已变动）。

---

## 1. 项目是什么

**私人日记辅助工具（"日记陪伴者"）**，前后端单仓库。核心能力：

- 写/传/扫描 Markdown 日记，存为 `diaries/YYYY-MM-DD.md`（可被外部同步软件直接挂载）
- 每篇日记可让 AI 做**三阶段分析**：关键词、深层线索、建议与安慰、名言
- 一个**浮动 AI 陪伴者聊天框**：Agent 式对话，能语义搜索全部日记、引用历史日记佐证回复
- 中国水墨风 UI（宣纸/墨色/朱砂印章），信纸书信展开动画

仓库已推送 GitHub：https://github.com/renzaoren666/diary-companion

## 2. 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Python 3.11+（本机 3.14）、FastAPI、uvicorn、aiosqlite、pydantic-settings |
| LLM | DeepSeek，走 OpenAI SDK（Chat Completions），`openai>=1.50` |
| 向量检索 | `sqlite-vec`（vec0 虚拟表）+ `sentence-transformers`（`BAAI/bge-small-zh-v1.5`，本地 CPU，512 维） |
| 前端 | React 19、Vite 8、TypeScript 6、Tailwind CSS 4、react-markdown |
| 存储 | SQLite（`data/diary.db`）+ Markdown 文件（`diaries/`） |
| CI | GitHub Actions（backend Python 3.11 compileall + frontend Node 22 build） |

## 3. 目录结构

```
diary-companion/
├── backend/                 # FastAPI 应用
│   ├── main.py              # 应用入口、lifespan、CORS、启动批量索引
│   ├── config.py            # pydantic-settings（env_prefix=DIARY_）
│   ├── database.py          # 建表 + 迁移 + 向量表初始化
│   ├── models.py            # Pydantic 模型 / SSE 事件类型
│   ├── prompts/             # 系统提示词（.txt）
│   ├── routers/             # API 路由
│   └── services/            # LLM / agent / embedding / 分析 业务层
├── frontend/                # Vite + React
│   └── src/
│       ├── App.tsx          # 视图状态 + 浮动聊天窗（拖拽/缩放/悬浮球）+ 书信动画
│       ├── api/client.ts    # 全部 API 封装 + SSE 解析
│       ├── components/      # Sidebar / ChatPanel / ReportView / DiaryEditor / ...
│       ├── types/index.ts   # 前后端共享类型
│       └── index.css        # 水墨风设计令牌 + 动画 keyframes
├── diaries/                 # Markdown 源文件（与同步软件挂载目录）
├── data/                    # SQLite 数据库（gitignore）
├── .github/workflows/ci.yml
├── start.bat                # 一键启动（本机路径硬编码）
└── HANDOFF.md               # 本文件
```

## 4. 运行方式

```powershell
# 后端（项目根目录）
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
python backend/main.py
# 等价：cd backend && uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# 前端
cd frontend
npm ci
npm run dev   # http://localhost:5173，dev proxy: /api → 127.0.0.1:8000
```

- 一键启动：`start.bat`（**硬编码**了 `C:\Python314\python.exe` 与仓库绝对路径）
- VSCode 调试：`.claude/launch.json` 里 `backend` / `frontend` 两个配置
- 环境变量（`.env`，`DIARY_` 前缀）：`DIARY_DEEPSEEK_API_KEY`、`DIARY_DEEPSEEK_BASE_URL`、`DIARY_DEEPSEEK_MODEL`

## 5. 架构与数据流

```
新建/上传/扫描日记
  → SQLite diaries 表 + 写 diaries/*.md + 后台异步向量索引(diary_embeddings)
打开日记
  → ReportView 展示原文 + analyses 表（无分析则提示"开始 AI 分析"）
AI 分析
  → POST /api/diaries/{id}/analyze → services/analyzer.analyze_diary → LLM → 标签解析 → 存 analyses
AI 对话（主力 = Agent 流式）
  → POST /api/chat/stream (SSE)
  → services/agent.run_agent 循环：LLM 工具调用 → 执行工具 → 回填 → 最多 5 轮
  → 工具：search_diaries(向量检索) / read_diary(全文) / list_diary_dates / get_current_diary_context
  → 结束时持久化 user/assistant 消息到 chat_messages，done 事件回传 conversation_id
```

### 5.1 对话系统（重点）

有两个聊天入口，**Agent 流式是主力**：

- `POST /api/chat/stream`（[agent_chat.py](backend/routers/agent_chat.py)）：SSE，事件类型 `thinking / tool_call / tool_result / token / done / error`。自动建对话、注入当前日记上下文 + 历史分析，前端不传 `conversation_id` 时自动创建。
- `POST /api/chat`（[chat.py](backend/routers/chat.py)）：旧的简单聊天（无工具调用、非流式），无 `conversation_id` 关联，仍写 chat_messages。

**对话历史传递方式**：前端每次请求把 `body.history`（ChatMessage[]）整体发给后端拼进 messages；后端 agent 循环内把 `tool_calls`/`tool` 消息追加到同一个列表并回传。**SSE 过程中不增量持久化**，只在对话结束后一次性写入完整 user + assistant 消息。

**关键限制**：`read_diary` 每轮对话最多 5 次（[agent.py](backend/services/agent.py) 硬编码）；`search_diaries` limit 上限 20。

### 5.2 向量检索

- `services/embeddings.py`：`bge-small-zh-v1.5` 模型**只走本地缓存**（`local_files_only=True`），首次需手动下载到 HF 缓存；国内用 `HF_ENDPOINT=https://hf-mirror.com` 镜像。
- `diary_embeddings` 是 vec0 虚拟表，`vec_distance_cosine` 做 KNN，按 `distance` 升序。
- 启动时 `main.py` lifespan 后台批量索引"未索引"的日记（对比 diary_embeddings 里的 ID 集合）。
- 注意：代码里 `VECTOR_DIM=512` 且注释说明 bge-small-zh 输出 512 维（非常见 384），建表用了 `float[512]`，改动模型维度时要同步改。

### 5.3 配置与设置

- API Key 存两处：`.env`（可选）与 SQLite `settings` 表（前端"设置"弹窗写入）。启动时 DB 里的 key 覆盖 `settings.deepseek_api_key`。
- CORS 白名单：`localhost:5173`、`127.0.0.1:5173`、`192.168.31.189:5173`（局域网访问）。
- 前端 `vite.config.ts`：`host: 0.0.0.0`，`/api` 代理到 `127.0.0.1:8000`。

## 6. 数据模型（SQLite）

| 表 | 说明 |
|---|---|
| `diaries` | id, content, date, source_path, title, created_at, updated_at |
| `analyses` | diary_id 唯一外键, keywords, clues, advice, quote, quote_author |
| `chat_messages` | diary_id, conversation_id, role(user/assistant), content, created_at |
| `conversations` | diary_id, title, created_at, updated_at |
| `settings` | key/value（存 deepseek_api_key） |
| `md_files` | 上传/扫描的 md 文件记录（diary_id, filename, original_name, stored_path, file_size） |
| `diary_embeddings` | vec0 虚拟表（diary_id, embedding float[512]） |

迁移逻辑：`database.py` 里 `_migrate_add_title_column`（补 title 列）、`_migrate_add_conversation_table`（建 conversations 表 + 给 chat_messages 补 conversation_id 列），**已有数据库启动时会自动迁移**。

## 7. 前端要点

- **App.tsx**：`view: empty | editor | report` 三视图。浮动聊天窗 `FloatingChatWindow` 自包含：标题栏拖拽、右下角缩放、最小化悬浮球（独立位置、Pointer 捕获区分"点击展开"vs"拖拽"）、全视口 clamp（`clampViewport`）。书信展开动画 `EnvelopeOverlay`（z-30，桌面端避开侧边栏 `left:256px`）。
- **ChatPanel.tsx**：SSE 消费（abort 支持）、对话下拉切换、新建对话、工具调用 → 中文 loading 文案（`TOOL_LABELS`）。**已实现对话切换/新建**，但**没有重命名/删除对话的 UI**。
- **ReportView.tsx**：日记原文（可折叠）+ 分析三区块 + 名言卡片 + 日期修改。
- **Sidebar.tsx**：日记列表（按日期倒序）+ 新建 + 扫描 `diaries/` + 删除。移动端抽屉。
- **index.css**：`@theme` 定义设计令牌（`--color-paper/ink/cinnabar/gold/...`）、`.md` 富文本排版、`.seal` 印章、书信动画 keyframes（含 `prefers-reduced-motion` 降级）。
- 字体加载依赖 Google Fonts（`Ma Shan Zheng` / `Noto Serif SC`），离线/墙内环境需自托管。

## 8. 关键 API 一览

| 端点 | 说明 |
|---|---|
| `GET /api/diaries` · POST/GET/PUT/DELETE `/api/diaries/{id}` | 日记 CRUD（写/删日记会同步 diaries/*.md 与向量索引） |
| `POST/GET /api/diaries/{id}/analyze` | 触发/读取分析（`force=true` 强制重跑） |
| `POST /api/chat/stream` | **Agent 流式聊天**（SSE） |
| `POST /api/chat` | 旧简单聊天 |
| `GET/POST/PUT/DELETE /api/conversations[/{id}]` · `GET .../messages` | 对话管理（后端已完整） |
| `GET/PUT /api/settings` | 读取/写入 API Key |
| `POST /api/upload-md` · `GET /api/md-files` · `POST /api/scan-diaries` · `POST /api/sync-diaries` · `POST /api/refresh-diary/{id}` | md 文件导入/扫描/同步/刷新 |
| `GET /api/health` · `GET /`（重定向 /docs） | 健康检查 / Swagger |

## 9. ⚠️ 已知问题与坑

### 9.1 隐私风险（✅ 已于 2026-07-31 处理）

处理前：`diaries/*.md`（真实日记）、`data/diary.db`、`node_modules/`、`__pycache__/*.pyc` 都被误提交进 git 历史（`.gitignore` 只影响未跟踪文件），且仓库已推到 GitHub。

已完成的处理：
- 用 `git filter-repo` 在临时镜像中重写全部历史，**彻底清除** `diaries/`、`data/`、`node_modules/`、`frontend/node_modules/`、`backend/**/__pycache__/`（含 `.pyc`）、`.env*`、`*.db`。
- 强制推送清理后的 `master`（旧 `65eb89d` → 新 `ac87253`），历史从 1.22 MiB 瘦到 107 KiB。
- 本地 `master` / `DSV4flash` 分支已同步到清理后的历史；磁盘上的 `diaries/`、`data/diary.db`、`node_modules/` **未删除**，现为未跟踪状态。
- 期间发现仓库**当前为 private**（非 README 所述公开），风险已进一步降低。
- **2026-09-20 复核：仓库现为 public**（`gh repo view renzaoren666/diary-companion`），README 已重写并带 Actions 徽章。因为公网可见，新增的截图 / 演示数据 / 文档写入前都要过一遍脱敏。

**后续注意**：
- 不要再把 `diaries/`、`data/`、`node_modules/`、`__pycache__` `git add` 进版本控制（`.gitignore` 已覆盖，但要小心 `git add -f` / `git add .` 之外的手动 add）。
- GitHub 可能缓存旧提交数据（凭 SHA 仍可访问），极端情况下可联系 GitHub 支持清除缓存；仓库已转为 public，脱敏只能靠“写入前检查”而不是靠仓库私有兜底。

### 9.2 其他

- `start.bat` 和 `.claude/launch.json` 硬编码了本机 Python 3.14 路径与仓库绝对路径，换机器要改。
- **日期/标题解析规则已统一**（2026-09-20）：`routers/md_files.py::_resolve_date_and_title(filename, path, content)`，上传 / 扫描 / 同步三处共用。日期：文件名开头的 `YYYY-MM-DD` 优先 → 否则文件创建时间（无 path 时今天）；标题：文件名去掉日期前缀后的部分 → 正文 `# 一级标题` → 文件名本身。注意同步路径的“更新”分支不重写 date/title（文件改名不会改已有记录的日期）。
- embedding 模型只读本地缓存，首次部署需先联网下载模型（或用 hf-mirror）。
- 日记内容在写入 DB 时被截断到 **10000 字符**（upload/scan 路径；DiaryEditor 新建/编辑不截断）。
- `chat_messages` 无 `conversation_id` 的旧消息（`/api/chat` 时代遗留）在前端"无对话"时会混在一起展示——前端 `handleSwitchConversation` 只按 `conversation_id` 取消息，需确认旧数据兼容。
- 前端 `stream_options: include_usage` 已在后端开启但**未使用**：usage 没有落库，这正是"api 消耗审计" todo 的切入点。
- 无用户鉴权/无多用户概念，假设单机本地使用；CORS 里已放开局域网 IP。
- 向量搜索失败（扩展/模型缺失）只是 `print` 警告，聊天会退化为无工具纯聊。

## 10. 当前进度与待办（来自 todo.md）

| 状态 | 项 | 评估 |
|---|---|---|
| ✅ | ai聊天位置调节 | 已完成（浮动窗拖拽/缩放/悬浮球/防越界） |
| ⛔ | responses api支持 | **建议不做**。当前走 OpenAI SDK Chat Completions 已覆盖全部需求；DeepSeek 的 Responses API 目前仅 `deepseek-v4-flash` 支持，`deepseek-v4-pro`（默认模型）要到 2026-08 初，且其实现静默忽略 `previous_response_id/conversation/store`（仍无状态）。迁移纯成本零收益。 |
| ✅ | 对仓库公开进行相关脱敏及相关处理 | 已完成（2026-07-31）：git filter-repo 重写历史清除 diaries/data/node_modules/__pycache__ 并强推，见 §9.1。 |
| 🟢 | api消耗审计 | 简单。`chat_stream` 已带 `include_usage`，补 usage 表 + 在 agent/analyze 落库 + 查询端点即可。 |
| 🟡 | 聊天记录管理 | 后端已完整（conversations CRUD），缺前端重命名/删除对话 UI。 |
| 🟠 | 全局记忆影响ai分析 | 最复杂。需设计"记忆从哪来/存什么/怎么取"，在 analyzer + agent_chat 系统提示词注入；可复用现有向量检索基础设施。 |

## 11. 编码约定（改动前必读）

- **后端**：`async def` + aiosqlite；业务逻辑放 `services/`，HTTP 放 `routers/`，提示词放 `prompts/*.txt`；数据库连接用完 `finally: await db.close()`；向量索引一律 `asyncio.to_thread` 包同步 sqlite-vec 操作。
- **前端**：组件内全中文文案；样式用 Tailwind + 设计令牌（`bg-card`、`text-ink`、`bg-cinnabar`、`text-[12px]` 等），不要写死色值；富文本用 `ReactMarkdown` + `.md` class；动画新增请遵循 `prefers-reduced-motion` 降级。
- **SSE 契约**：后端事件 dict 必须为 `{type, ...}` 且 `json.dumps(..., ensure_ascii=False)`；前端 `StreamEvent` 类型在 `types/index.ts`，两边字段需同步。
- **提交信息**：中文，形如 `fix(ui): ...` / `feat(backend): ...`。

## 12. 给被交接者的启动清单

1. 隐私脱敏已完成（见 §9.1），正常开发即可；注意别再把 `diaries/`、`data/`、`node_modules/`、`__pycache__` 加回版本控制。
2. 确认 `.env` 有 `DIARY_DEEPSEEK_API_KEY`（或在前端"设置"里填一次，会持久化到 settings 表）。
3. 首次运行等启动日志出现"向量存储初始化成功"，若失败检查 sqlite-vec 扩展与模型缓存。
4. 想继续待办：从"api 消耗审计"或"聊天记录管理前端 UI"入手，这两个最便宜；"全局记忆"先写设计再动手。