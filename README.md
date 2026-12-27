# 日记陪伴 · Diary Companion

> **写给自己的中文日记本。** 用 AI 读懂日记，也读懂你。
> 本地优先、单机自托管：日记是一堆 Markdown 文件，数据全在你自己电脑上。

[![CI](https://github.com/renzaoren666/diary-companion/actions/workflows/ci.yml/badge.svg)](https://github.com/renzaoren666/diary-companion/actions/workflows/ci.yml)
[![CodeQL](https://github.com/renzaoren666/diary-companion/actions/workflows/codeql.yml/badge.svg)](https://github.com/renzaoren666/diary-companion/actions/workflows/codeql.yml)
[![Secret Scan](https://github.com/renzaoren666/diary-companion/actions/workflows/secret-scan.yml/badge.svg)](https://github.com/renzaoren666/diary-companion/actions/workflows/secret-scan.yml)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776ab?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38bdf8?logo=tailwindcss&logoColor=white)

<img src="docs/screenshots/04-analysis.png" alt="AI 三阶段分析结果" width="860">

---

## 📖 这是什么东西

一个**只给自己看**的日记工具，由三件事组成：

1. **写** —— 每天写一篇，存成 `diaries/2026-09-20.md`，随时能用 Git、坚果云、OneDrive 直接同步（它就是个文件夹）。
2. **读** —— 让 AI 把日记拆成「关键词 / 洞察 / 建议与安慰 / 一句名言」。理性反思的日记会得到坦诚的批评，情绪低落的日记只会得到共情。
3. **聊** —— 右下角有个浮动 AI 陪伴者。它能**用语义检索翻出你几个月前的日记**，把过去和现在摆在一起，再回答你。

中国水墨风界面（宣纸、墨色、朱砂印章），打开日记时有一封信被拆开的动画。

---

## ✨ 功能特性

### 1. 写日记 · 导入日记 · 与文件夹双向同步

| 新建日记 | 上传 Markdown |
|---|---|
| <img src="docs/screenshots/02-editor.png" width="420"> | <img src="docs/screenshots/09-upload.png" width="420"> |

- **新建**：选日期、写正文、实时字数统计，保存即落盘为 Markdown 文件。
- **导入**：拖拽 `.md` / `.markdown` / `.txt` 到上传弹窗即可，支持拖放和点击选择。
- **同步**：日记列表**以文件夹为唯一数据源**。应用打开时、点侧边栏 ⟳ 时执行三向同步 —— 文件夹里新增的文件会被导入、被外部编辑器改过的文件会更新到库里、**被删掉的文件会连带删除库中的日记记录（含 AI 分析与聊天记录）**。
- **命名约定**：文件名以 `YYYY-MM-DD` 开头（如 `2026-09-18-怀疑自己在原地打转.md`）时，日期取文件名、标题取日期后面的部分；没有日期前缀则回退为「文件创建时间 + 文件名」。
- 因此你可以放心用任何 Markdown 编辑器 / 同步网盘在外部管理日记，应用只是它的一个视图。
- 日记文件夹路径可以在「设置 → 📂 日记存储」里改成任意绝对路径（比如网盘同步目录）。

### 2. AI 三阶段分析

<img src="docs/screenshots/05-analysis-advice.png" alt="建议与安慰与名言" width="760">

点「✨ 开始 AI 分析」，AI 会按三个层次读你的日记：

| 阶段 | 产出 | 说明 |
|---|---|---|
| 🏷 关键词 | 3–6 个短词 | 覆盖当天核心事件、情绪、主题 |
| 🔍 洞察 | 2–4 条线索 | 不复述日记，而是挖掘你没意识到的进步、反复出现的情绪模式、看似负面实则积极的信号、自我评判里的盲点 |
| 💌 建议与安慰 | 一段回应 | 真诚肯定 + 可操作的小建议；情绪脆弱时**完全关闭批判**，只给陪伴 |
| 📜 名言 | 一句 + 作者 | 与当天情境具体呼应，不写「加油」这种套话 |

- 分析结果与日记原文同页展示，原文可折叠。
- 不满意可以「重新分析」覆盖旧结果。
- 分析提示词在 [`backend/prompts/diary_analysis.txt`](backend/prompts/diary_analysis.txt)，想改语气直接改这个文件。

### 3. 会翻旧账的 AI 陪伴者（Agent + 语义检索）

<img src="docs/screenshots/06-chat.png" alt="浮动 AI 对话窗" width="620">

右下角的浮动对话框，不是普通的单轮聊天机器人，而是一个**带工具的 Agent**：

- **流式输出**（SSE），逐字出现，随时可以点「停止」中断。
- **工具调用**：AI 会自己决定去不去翻旧日记，界面上会显示「正在搜索相关日记…」「正在阅读日记…」这类中文状态。
  - `search_diaries` —— 向量语义检索全部日记（本地 embedding，不是关键词匹配）
  - `read_diary` —— 读某一天的全文（每轮对话最多 5 次）
  - `list_diary_dates` —— 列出所有日记日期
  - `get_current_diary_context` —— 取当前这篇日记及其分析
- **多轮对话管理**：下拉框切换历史对话、`+` 新建对话，消息持久化在库里，关掉再回来还在。
- 打开某篇日记时聊天，会自动带上这篇日记的原文与已有分析作为上下文。
- 聊天提示词在 [`backend/prompts/chat_agent.txt`](backend/prompts/chat_agent.txt)（旧版 `/api/chat` 的简单回复在 [`backend/prompts/chat_simple.txt`](backend/prompts/chat_simple.txt)），想调语气直接改文件。
- **窗口随意摆**：拖动标题栏移动、拖右下角缩放、点最小化收成一颗悬浮球（悬浮球也能拖，位置独立记忆）。

### 4. 一天一封「信」

点开日记时会播放一段 2.3 秒的信封展开动画：信笺升起、竖排「见字如面」、朱砂印章落款，然后内容浮现。
（系统开启「减少动态效果」时会自动跳过。）

### 5. 水墨风界面 · 可调节显示

<img src="docs/screenshots/01-home.png" alt="首页空状态" width="680">

- 设计令牌统一在 [`frontend/src/index.css`](frontend/src/index.css)：宣纸 `paper`、墨色 `ink`、朱砂 `cinnabar`、赭金 `gold`、竹青 `bamboo`。
- **文字大小 13–22px**、**界面缩放 80%–130%**，两档滑块都在设置里，实时生效并记住（存 localStorage）。
- 桌面端固定侧边栏，移动端抽屉式侧栏 + 自适应卡片布局。

### 6. 隐私与安全

- 日记 = 你自己的 Markdown 文件；AI 分析与对话记录 = 本地 SQLite（`data/diary.db`）。
- API Key 存在本地 `settings` 表（或 `.env`），**不会**随代码上传；只有调用 DeepSeek 时才出网。
- `diaries/`、`data/`、`.env` 均在 `.gitignore` 中。
- 仓库自带三道 CI 门禁：CI 构建、CodeQL 安全扫描、Gitleaks 全历史密钥扫描。

---

## 📸 关于截图

以上截图取自 [`docs/screenshots/`](docs/screenshots/)。设置弹窗、最小化悬浮球、移动端、书信动画这几张还没拍，所以正文里也没引用 —— 哪天拍好了，把图丢进同一个目录（文件名约定见 [`docs/screenshots/README.md`](docs/screenshots/README.md)）就能直接插进来。

拍摄用的演示日记（纯虚构）放在 [`docs/demo-diaries/`](docs/demo-diaries/)，想自己试一遍可以照拍摄脚本里的步骤搭一个演示文件夹。

---

## 🚀 快速开始

**环境要求**：Python 3.11+（推荐 3.12/3.14）、Node.js 20.19+（Vite 8 要求）、一个 AI 服务的 API Key（默认 DeepSeek，[申请地址](https://platform.deepseek.com/)；也可以接入任意 OpenAI 兼容厂商，本机 Ollama / LM Studio 可免 Key）。

### Windows（PowerShell）

```powershell
git clone https://github.com/renzaoren666/diary-companion.git
cd diary-companion

# 后端依赖
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```

```powershell
# 启动后端（方式 A：推荐）
cd backend
..\.venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

```powershell
# 启动后端（方式 B）
python backend\main.py
```

```powershell
# 启动前端
cd frontend
npm ci
npm run dev
```

打开 <http://localhost:5173> → 右上角「设置 → API 设置」选择厂商预设（或直接填 Base URL / 模型）并填入 API Key → 开始写。

也可以直接双击 `start.bat` 一键启动：它会使用项目内的 `.venv\Scripts\python.exe`，并在启动前检查虚拟环境与依赖是否完整（缺失时给出修复命令，不再依赖硬编码的本机 Python 路径）。

### 桌面壳（Electron，最小验证版）

仓库里已有一个可运行的 Electron 验证壳：它负责拉起 Python 后端、健康检查、加载构建后的前端，退出时回收后端。

```powershell
cd frontend
npm run build
cd ..\electron
npm install
npm start
```

- 详细说明、冻结后端（PyInstaller）与免安装解包版（electron-builder `--dir`）步骤见 [`electron/README.md`](electron/README.md)。
- 壳的数据写在 Electron `userData`（`data/diary.db`、`diaries/`），**不会自动读取仓库里的 `data/` 与 `diaries/`**；旧数据迁移还没做，源码运行方式不受影响。
- 目前是最小验证，不是正式发行版：尚无安装器、图标、签名、自动更新。

### macOS / Linux

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

cd backend && uvicorn main:app --host 0.0.0.0 --port 8000 --reload   # 终端 1
cd frontend && npm ci && npm run dev                                  # 终端 2
```

> ⚠️ **Intel Mac（x86_64）用户**：PyPI 上最新 torch 没有 x86_64 轮子，直接装最新版会在 import 时崩溃。请按 [`兼容性问题.md`](兼容性问题.md) 锁定 `torch==2.2.2 / transformers==4.44.2 / sentence-transformers==3.4.1 / numpy==1.26.4`，并使用 Python ≤3.12。

### 首次运行会怎样

1. 自动创建 `data/diary.db` 与 `diaries/` 目录（已存在则自动迁移表结构）。
2. 后台扫描未建索引的日记；日志出现 `向量存储初始化成功` 表示语义检索可用。
3. **如果本地没有 embedding 模型缓存，语义检索会静默降级**（聊天仍可用，只是 AI 翻不了旧日记）。手动下载一次即可：

```powershell
$env:HF_ENDPOINT="https://hf-mirror.com"
python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('BAAI/bge-small-zh-v1.5')"
```

```bash
# macOS / Linux
HF_ENDPOINT=https://hf-mirror.com python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('BAAI/bge-small-zh-v1.5')"
```

---

## ⚙️ 配置

### 界面内配置（推荐）

右上角「设置」：

| 项 | 说明 |
|---|---|
| 🎨 文字大小 / 界面缩放 | 13–22px / 80%–130%，存浏览器 localStorage |
| 🔑 API 设置 | 任意 OpenAI 兼容厂商（Chat Completions）：内置 DeepSeek / OpenAI / OpenRouter / 硅基流动 / Moonshot / 通义千问 / 智谱 / Ollama / LM Studio 预设，也可自定义 Base URL 与模型名。API Key 存本地 `settings` 表，写入后覆盖环境变量配置；带「测试连接」按钮 |
| 📂 日记文件夹路径 | 绝对路径，保存后 `/diaries` 静态挂载即时切换 |

默认模型为 DeepSeek 的 `deepseek-v4-pro`，可在设置里切换为其他厂商或模型，保存后立即生效、无需重启。Base URL 填到 `/v1` 这一层即可（如 OpenAI 的 `https://api.openai.com/v1`）。本机地址（`localhost` / `127.0.0.1`）允许留空 API Key。DeepSeek 专有的 `thinking` 预算参数默认只在「官方端点 + v4 系列模型」时自动发送，避免其他厂商因不认识该字段报 400；可用 `DIARY_THINKING_MODE=on/off` 强制开关。未配置时点击分析或聊天会得到友好提示与「去设置」入口，不会隐藏日记原文或产生空对话。

### 环境变量（可选）

`.env` 文件放在**启动命令所在目录**（`cd backend` 启动即 `backend/.env`；从项目根启动即根目录 `.env`）：

```ini
DIARY_DEEPSEEK_API_KEY=sk-xxxxxxxx
DIARY_DEEPSEEK_BASE_URL=https://api.deepseek.com
DIARY_DEEPSEEK_MODEL=deepseek-v4-pro
DIARY_DATA_DIR=D:\diary-data
DIARY_MD_STORAGE_DIR=D:\diary-data\diaries
```

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DIARY_DEEPSEEK_API_KEY` | 空 | 留空时可接入本机免 Key 服务，否则必须在前端设置里填 |
| `DIARY_DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | 可指向任何 OpenAI 兼容端点（名称保留仅为兼容旧配置） |
| `DIARY_DEEPSEEK_MODEL` | `deepseek-v4-pro` | 任意厂商的模型名称 |
| `DIARY_THINKING_MODE` | `auto` | DeepSeek 专有 thinking 参数：`auto` 仅官方端点 v4 系列发送；`on` / `off` 强制开关 |
| `DIARY_DATA_DIR` | `./data` | SQLite 存放目录 |
| `DIARY_DB_PATH` | `<data_dir>/diary.db` | 数据库文件 |
| `DIARY_MD_STORAGE_DIR` | `./diaries` | 日记 Markdown 目录 |

---

## 🧱 技术栈

| 层 | 选型 |
|---|---|
| 后端 | Python 3.11+ · FastAPI · uvicorn · aiosqlite · pydantic-settings |
| LLM | DeepSeek 等任意 OpenAI 兼容厂商（OpenAI SDK / Chat Completions，`openai>=1.50`） |
| 检索 | `sqlite-vec`（vec0 虚拟表 + 余弦 KNN） · `sentence-transformers` 本地 CPU 推理 · `BAAI/bge-small-zh-v1.5`（512 维） |
| 前端 | React 19 · TypeScript 6 · Vite 8 · Tailwind CSS 4 · react-markdown |
| 存储 | SQLite（`data/diary.db`）+ Markdown 文件（`diaries/`） |
| CI | GitHub Actions：CI（compileall + build）· CodeQL · Gitleaks |

---

## 🏗️ 架构

```mermaid
flowchart LR
  subgraph FE["前端 React 19 + Vite"]
    UI["侧边栏 / 信笺页 / 编辑器"]
    CHAT["浮动 AI 陪伴者<br/>SSE 流式消费"]
  end

  subgraph BE["后端 FastAPI"]
    R["routers/<br/>diaries · analyze · chat<br/>conversations · md_files · settings"]
    S["services/<br/>llm · analyzer · agent · embeddings"]
    P["prompts/*.txt"]
  end

  subgraph ST["本地存储"]
    DB[("diary.db<br/>SQLite + sqlite-vec")]
    MD[("diaries/*.md")]
  end

  DS["DeepSeek API"]
  HF["bge-small-zh-v1.5<br/>本地 embedding 模型"]

  UI --> R
  CHAT -->|"POST /api/chat/stream"| R
  R --> S
  S --> P
  S -->|"分析 / 对话"| DS
  S -->|"向量索引 & 检索"| HF
  S --> DB
  R --> DB
  R --> MD
```

**一次 AI 对话的数据流**：

```
用户输入
  → POST /api/chat/stream (SSE)
  → agent.run_agent 循环（最多 5 轮）
       ├─ LLM 决定调用工具
       ├─ search_diaries：向量 KNN 命中历史日记
       ├─ read_diary / list_diary_dates / get_current_diary_context
       └─ 工具结果回填 → LLM 继续
  → 事件流：thinking / tool_call / tool_result / token / done / error
  → 结束后整体落库 chat_messages，done 事件回传 conversation_id
```

---

## 📁 目录结构

```
diary-companion/
├── backend/                  # FastAPI 应用
│   ├── main.py               # 入口：lifespan、CORS、启动批量索引
│   ├── config.py             # pydantic-settings（前缀 DIARY_）
│   ├── database.py           # 建表 / 迁移 / 向量表
│   ├── models.py             # Pydantic 模型与 SSE 事件类型
│   ├── prompts/              # 系统提示词（可自由改写）
│   ├── routers/              # HTTP 路由
│   └── services/             # llm / agent / analyzer / embeddings / title_extractor
├── frontend/src/
│   ├── App.tsx               # 视图状态 + 浮动聊天窗 + 书信动画调度
│   ├── api/client.ts         # API 封装 + SSE 解析
│   ├── components/           # Sidebar / ReportView / DiaryEditor / ChatPanel / ...
│   ├── types/index.ts        # 前后端共享类型
│   └── index.css             # 水墨设计令牌 + 动画 keyframes
├── diaries/                  # 日记 Markdown（gitignore）
├── data/                     # SQLite 数据库（gitignore）
├── docs/
│   ├── demo-diaries/         # 截图/试用用的假日记
│   └── screenshots/          # README 截图 + 拍摄脚本
├── start.bat                 # Windows 一键启动
├── electron/                 # Electron 最小验证壳（main.js / 打包脚本，见 electron/README.md）
├── HANDOFF.md                # 开发者交接文档（架构 / 坑 / 约定）
└── 兼容性问题.md             # 跨平台安装问题与改进建议
```

---

## 🔌 API 一览

后端启动后可在 <http://127.0.0.1:8000/docs> 查看完整 Swagger。

| 端点 | 说明 |
|---|---|
| `GET /api/health` | 健康检查 |
| `GET /api/diaries` · `GET/POST/PUT/DELETE /api/diaries/{id}` | 日记 CRUD（写入/删除同步 md 文件与向量索引） |
| `POST/GET /api/diaries/{id}/analyze` | 触发 / 读取 AI 分析（`force=true` 重跑） |
| `POST /api/chat/stream` | **Agent 流式聊天（SSE）**，主力入口 |
| `POST /api/chat` | 简单非流式聊天（无工具调用，兼容保留） |
| `GET/POST/PUT/DELETE /api/conversations[/{id}]` · `GET .../messages` | 对话管理 |
| `GET/PUT /api/settings` | 读取 / 写入 API Key、日记目录 |
| `POST /api/upload-md` · `GET /api/md-files` · `POST /api/scan-diaries` · `POST /api/sync-diaries` · `POST /api/refresh-diary/{id}` | 导入 / 扫描 / 同步 / 刷新 |
| `/diaries/*` | 日记 Markdown 的静态挂载 |

---

## ❓ 常见问题

**Q：能接 OpenAI / OpenRouter / 硅基流动 / 本地 Ollama 等模型吗？**
可以。只要是 OpenAI 兼容的 Chat Completions 接口都能用：在「设置 → API 设置」选择厂商预设或自定义，填写 Base URL 与模型名（以及该厂商的 API Key），点「测试连接」验证即可，保存后立即生效。本地 Ollama / LM Studio 地址（`localhost` / `127.0.0.1`）可以留空 Key。

**Q：分析结果只有关键词，洞察/建议是空的？**
历史上出现过：`deepseek-v4-pro` 是推理模型，`max_tokens` 同时约束思考与正文，思考吃满配额后正文被截断，标签未闭合导致解析为空。现已修复（限制 thinking 预算 1024 + `max_tokens=8192` + 解析容错），见 `services/llm.py`、`services/analyzer.py`。若仍出现，先检查设置里的模型名是否正确。

**Q：AI 说「找不到相关日记」/ 不会引用旧日记？**
说明本地 embedding 模型不可用，向量检索静默降级。按上文命令手动下载一次模型即可。

**Q：文件名里的日期会被识别吗？怎么命名比较好？**
会。文件名以 `YYYY-MM-DD` 开头时（如 `2026-09-18-怀疑自己在原地打转.md`），**日期取文件名**、**标题取日期后面的部分**；没有日期前缀的文件回退为「文件创建时间 + 文件名（去扩展名）」，若正文里有 `# 一级标题` 则优先用它当标题。应用自己新建的日记就是 `YYYY-MM-DD.md`。导入后想改日期，点开日记再点左上角的大号日期即可。

**Q：会不会把我的日记传到哪去？**
只有「AI 分析」和「AI 聊天」会把相关文本发给你配置的 LLM 端点（默认 DeepSeek）。不点这两个功能，应用完全离线。

**Q：能从手机/局域网访问吗？**
可以。后端监听 `0.0.0.0`、前端 `host: '0.0.0.0'`，用电脑局域网 IP + `:5173` 访问即可。但 CORS 白名单是硬编码的（`localhost:5173`、`127.0.0.1:5173`、`192.168.31.189:5173`），换成你的 IP 需要改 `backend/main.py` 的 `allow_origins`。**注意目前没有任何鉴权**，别直接暴露到公网。

**Q：更新 `diaries/` 文件夹后，库里怎么没变化？**
同步触发时机是：应用打开时、点侧边栏 ⟳ 按钮。移动端在抽屉里。

**Q：笔记内容被截断？**
上传 / 扫描路径会把内容截到 10000 字符（应用内新建/编辑不截断）。

**Q：前端起不来 / 端口被占用？**
Vite 自动换到 5174、5175…；后端固定 8000，被占用时改 `-port` 并同步改 `frontend/vite.config.ts` 的 proxy target。

---

## 🗺️ 路线图

- [ ] **API 消耗审计**：`include_usage` 已开启但未落库，补 usage 表与查询页
- [ ] **日历查找**：按日历视图定位日记
- [ ] **聊天记录管理**：后端 conversations CRUD 已完整，缺前端的重命名 / 删除对话 UI
- [ ] **全局记忆**：让长期的「关于你」的记忆影响分析与回复（可复用现有向量检索）
- [ ] 打包发布（避免手动装 Python/Node）
- [ ] Responses API 支持（暂缓：DeepSeek 侧支持有限，收益低）

---

## 🤝 贡献与开发约定

- 提交信息用中文，形如 `fix(ui): ...` / `feat(backend): ...`。
- 后端：`async def` + aiosqlite；业务逻辑放 `services/`，HTTP 放 `routers/`，提示词放 `prompts/*.txt`；向量操作一律用 `asyncio.to_thread` 包同步 sqlite-vec 调用。
- 前端：组件内文案全中文；样式统一用 Tailwind + 设计令牌（`bg-card`、`text-ink`、`bg-cinnabar`…），不要写死色值；动画需带 `prefers-reduced-motion` 降级。
- SSE 契约：后端事件必须是 `{type, ...}` 且 `ensure_ascii=False`；前端 `StreamEvent` 在 `types/index.ts`，两边字段需同步。
- 本地校验：`cd frontend && npm run build`；后端 `python -m compileall backend`。

---

## 📚 相关文档

| 文档 | 内容 |
|---|---|
| [`HANDOFF.md`](HANDOFF.md) | 开发者交接文档：架构、数据模型、编码约定、已知坑 |
| [`兼容性问题.md`](兼容性问题.md) | macOS/Intel 实测记录与跨平台改进建议 |
| [`docs/screenshots/README.md`](docs/screenshots/README.md) | 截图拍摄脚本（含演示数据准备步骤） |
| [`todo.md`](todo.md) | 待办清单（本地文件，未纳入版本控制） |

## 📄 许可证

仓库暂未添加开源许可证文件。如需公开使用 / 二次分发，建议补一份 `LICENSE`（如 MIT）。
