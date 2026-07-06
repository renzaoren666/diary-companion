# diary-companion

> 私人日记辅助工具 — 前后端单仓库

## 目录
- `backend/`：Python 后端
- `frontend/`：前端（Vite + React/TS）
- `diaries/`：日记 Markdown 文件

## 快速开始

后端（在项目根目录运行）：

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
python backend/main.py
```

前端（在 `frontend/` 目录运行）：

```bash
cd frontend
npm ci
npm run dev
```

## 远程仓库
已推送到 https://github.com/renzaoren666/diary-companion

## 贡献
如果需要我可以添加更多说明、代码风格和 CI 配置。欢迎告诉我你想要的功能。
