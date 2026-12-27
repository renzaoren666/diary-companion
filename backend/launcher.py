"""桌面壳（Electron）与 PyInstaller 冻结包使用的后端启动入口。

端口由环境变量 DIARY_PORT 指定（桌面壳会选空闲端口），默认只监听本机回环地址。
"""
import multiprocessing
import os

import uvicorn

from main import app


def main():
    multiprocessing.freeze_support()
    host = os.environ.get("DIARY_HOST", "127.0.0.1")
    port = int(os.environ.get("DIARY_PORT", "8000"))
    log_level = os.environ.get("DIARY_LOG_LEVEL", "info")
    uvicorn.run(app, host=host, port=port, log_level=log_level)


if __name__ == "__main__":
    main()
