# 日记陪伴 · Electron 桌面壳（最小验证版）

## macOS Apple Silicon

GitHub Actions 的 **macOS desktop** 工作流在相关文件推送到 `main` / `master` 时构建，也可在 Actions 页面手动运行。构建通过后，从运行记录的 Artifacts 下载 `diary-companion-macos-arm64`，其中包含 DMG。工作流会验证打包后的后端索引和桌面启动。

推送 `v*` 标签（如 `v0.1.0`）会在构建和测试通过后创建对应的 GitHub Release，自动生成发布说明并附上 DMG。若 Release 已存在，则更新同名 DMG。普通分支构建和手动运行不会创建 Release。

在 Apple Silicon Mac 上本地构建需要支持 SQLite 扩展加载的 Python 3.11（例如 Miniforge）和 Node.js 22。以下命令从仓库根目录运行。

```bash
python3.11 -m venv .venv
.venv/bin/python -m pip install -r electron/requirements-desktop.txt

# 模型导出环境与桌面运行环境分开
model_env="$(mktemp -d)"
python3.11 -m venv "$model_env"
"$model_env/bin/python" -m pip install 'torch>=2.2,<3' 'transformers>=4.44,<5' 'onnx>=1.17,<2' huggingface-hub
"$model_env/bin/python" electron/scripts/prepare-model.py
"$model_env/bin/python" electron/scripts/export-embedding.py

npm --prefix frontend ci
npm --prefix frontend run build
bash electron/scripts/build-backend-mac.sh
npm --prefix electron ci
npm --prefix electron run dist:mac
```

产物位于 `dist/electron/`。当前只构建 arm64，尚未提供签名、公证或 Intel 版本。桌面版使用独立用户数据目录。实际使用仍需在 Mac 上验证。

---

> 这是打包可行性验证壳，不是正式发行版。2026-12-22 已在 Windows 11 x64 实机验证：
> 开发模式（`.venv` 后端）、PyInstaller 冻结后端、`electron-builder --dir` 解包版均可启动并正常渲染。

## 它做了什么

- 选一个本机回环空闲端口，拉起 Python 后端（开发模式用仓库 `.venv`，打包后用 `resources/backend/diary-backend.exe`）。
- 轮询 `GET /api/health`，就绪后把窗口加载到 `http://127.0.0.1:<port>/`；构建后的前端由 FastAPI 同源托管，所以前端 `/api` 相对路径无需改动。
- 数据写到 Electron `userData` 目录：`data/diary.db`、`diaries/*.md`、`logs/backend.log`。
- 退出时回收后端进程；带单实例锁；外部链接交给系统浏览器。
- `--smoke` 冒烟模式：隐藏窗口加载页面，检查 `#title`、`#root`、`/api/health`、`/api/diaries`，把结果写到 `DIARY_SMOKE_OUT` 后退出。

## 目录

```
electron/
├── main.js                  # 壳主进程：选端口、起后端、健康检查、开窗、回收
├── package.json             # electron / electron-builder 依赖与打包配置
├── scripts/
│   ├── prepare-model.ps1    # 把 bge-small-zh-v1.5 缓存复制进 resources 供打包
│   └── build-backend.ps1    # PyInstaller 冻结后端到 dist/backend/diary-backend
├── resources/               # 本地模型缓存（gitignore，不提交）
└── README.md
```

## 快速开始（开发模式）

前置：已按根 README 建好 `.venv` 并安装后端依赖、本机已有 embedding 模型缓存。

```powershell
# 1. 构建前端（后端会托管 frontend/dist）
cd frontend
npm run build

# 2. 安装壳依赖并启动
cd ..\electron
npm install
npm start
```

如果 `npm install` 后 `node_modules\electron\dist` 不存在（npm 11 可能不自动执行二进制下载），手动补一次：

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
node node_modules\electron\install.js
```

### 冒烟验证

建议用临时 `userData`，避免污染日常数据：

```powershell
$env:DIARY_USER_DATA_DIR = Join-Path $env:TEMP "diary-companion-smoke"
$env:DIARY_SMOKE_OUT = Join-Path $env:TEMP "diary-smoke.json"
npm run smoke
```

## 轻量桌面打包（Windows x64）

桌面版使用 ONNX Runtime 在本机计算 BGE 向量，保留日记索引和语义检索。
源码开发模式仍可使用 Sentence Transformers。导出模型仅在构建时需要 PyTorch。

在项目根目录执行

```powershell
.\.venv\Scripts\python.exe -m pip install -r electron/requirements-build.txt
Set-Location electron
npm install
npm run models:prepare
npm run models:export
npm run build:frontend
npm run backend:freeze
npm run dist:dir
Set-Location ..
.\.venv\Scripts\python.exe electron/scripts/smoke-embedding.py
```

产物位于 `dist/electron/win-unpacked/日记陪伴.exe`，分发时需保留整个目录。
本次轻量构建解包约 593 MB，之前约 1108 MB。ONNX 模型约 91 MB。
桌面启动冒烟可设置 `DIARY_USER_DATA_DIR` 和 `DIARY_SMOKE_OUT` 后运行 exe 的 `--smoke` 参数。

## 旧版打包记录

```powershell
cd electron

# 1. 准备模型缓存（只复制 bge-small-zh-v1.5，约 92 MB）
npm run models:prepare

# 2. 冻结后端（约 2.5 分钟，产物约 660 MB）
npm run backend:freeze

# 3. 打 win-unpacked（约 1.1 GB；网络直连 GitHub 慢时可加下面的镜像变量）
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm run dist:dir
```

产物：`dist/electron/win-unpacked/日记陪伴.exe`（整个目录一起分发，不能只拷 exe）。
打包版冒烟：`"dist\electron\win-unpacked\日记陪伴.exe" --smoke`，同样可用 `DIARY_USER_DATA_DIR` / `DIARY_SMOKE_OUT` 隔离与取结果。

## 数据位置（重要）

- 壳启动时总是通过 `DIARY_DATA_DIR` / `DIARY_MD_STORAGE_DIR` 把可写目录指到 `userData`；**不会**自动读写仓库里的 `data/` 与 `diaries/`。
- 开发/打包默认 `userData` 约在 `%APPDATA%\日记陪伴`（可用 `DIARY_USER_DATA_DIR` 覆盖）。
- 目前没有做旧数据迁移：想用壳里的现有日记，需要之后加迁移或从界面里导入/把日记目录设置过去；API Key 也要在壳的「设置」里重新填一次（或后续实现迁移）。
- 首次用壳打开是全新空白库；仓库源码运行方式（`start.bat` / uvicorn + Vite）完全不受影响。

## 环境变量（测试/调试）

| 变量 | 作用 |
|---|---|
| `DIARY_USER_DATA_DIR` | 覆盖 `userData`（数据、日记、日志与冒烟结果都放这里） |
| `DIARY_BACKEND_DIR` | 开发模式下改用指定冻结后端目录（不重新打 Electron 也能验证冻结后端） |
| `DIARY_PORT` | 指定后端端口，默认自动选空闲端口 |
| `DIARY_SMOKE_OUT` | `--smoke` 结果 JSON 输出路径 |
| `DIARY_FRONTEND_DIST` | 覆盖后端托管的前端产物目录 |
| `DIARY_PYTHON` | 开发模式指定 Python 解释器，默认仓库 `.venv\Scripts\python.exe` |
| `DIARY_BACKEND_TIMEOUT_MS` | 等待后端就绪的超时（默认开发 120s / 冻结 180s） |

## 已验证数据（本次实测）

| 项 | 结果 |
|---|---|
| 开发模式冒烟 | 退出码 0；title=日记陪伴、`#root` 已渲染、health ok；退出后无残留后端 |
| 后端独立运行 | `/`、静态 JS、SPA 兜底 200；未知 `/api/*` 404；新建日记写入隔离 `diaries/2026-12-22.md` |
| PyInstaller 冻结 | 约 2 分 37 秒构建；657.7 MB；启动到健康 6.5 秒 |
| 冻结后端检索 | 用随包模型缓存离线加载成功，新建日记后 `diary_embeddings` 写入 1 行 |
| 解包版 | 1108.1 MB；`--smoke` 退出码 0、耗时约 11 秒、`packaged=true`、无残留后端 |

冻结踩过的坑已写进脚本：`--add-data` 用绝对路径（`--specpath` 会改相对路径基准）；`kernels` 必须 `--collect-all`（否则缺 `python_depends.json` 启动即崩）。

## 正式打包前还需处理

- 没有安装器（NSIS/MSI）、图标（当前默认 Electron 图标）、代码签名、自动更新；未做 Windows 以外平台验证。
- 没有后端运行中崩溃的自动重启/友好提示；目前只在启动失败时弹日志路径。
- 包体约 1.1 GB、启动约 11 秒，主要来自 torch/sentence-transformers；正式发布可再评估 CPU torch 裁剪、模型首次下载、延迟加载。
- 旧数据迁移/设置复用（见上）；多个实例仅做了单实例锁，未做跨版本数据库迁移校验。
- 布局安全：页面无 CSP（开发期 Electron 会警告，打包后不显示告警，但正式版建议补）；未做菜单/快捷键与高 DPI 细节打磨。
- 前端样式仍 `@import` Google Fonts：离线或字体网络慢时首屏可能变慢、字体回退到系统楷体/宋体；正式版应改为自托管字体，壳这边已实测遇到过等待外链字体的卡顿。
