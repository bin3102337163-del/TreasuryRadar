"""桌面入口：后台 FastAPI + 独立桌面窗口（pywebview / Edge --app 兜底）"""
import ctypes
import inspect
import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
    RESOURCE_DIR = Path(sys._MEIPASS)
else:
    RESOURCE_DIR = Path(__file__).resolve().parent

APP_DIR = RESOURCE_DIR / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from paths import get_data_dir  # noqa: E402

DATA_DIR = get_data_dir()
if sys.platform == "darwin":
    ICON_PATH = RESOURCE_DIR / "assets" / "logo.icns"
else:
    ICON_PATH = RESOURCE_DIR / "assets" / "logo.ico"
if not ICON_PATH.exists():
    ICON_PATH = RESOURCE_DIR / "assets" / "logo.png"

# pythonw / --noconsole 无控制台时 stdout/stderr 为 None，会让 uvicorn 日志初始化崩溃，这里改写到用户数据目录日志
if sys.stdout is None or sys.stderr is None:
    _log = open(DATA_DIR / "app.log", "a", encoding="utf-8", buffering=1)
    sys.stdout = sys.stdout or _log
    sys.stderr = sys.stderr or _log

import httpx  # noqa: E402
import uvicorn  # noqa: E402

PORT = 18765
URL = f"http://127.0.0.1:{PORT}/"
TITLE = "美国财政部发债与回购监控"
APP_USER_MODEL_ID = "TreasuryRadar.App.1.0"


def set_windows_app_id():
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
    except Exception:
        pass


def alive() -> bool:
    try:
        return httpx.get(URL + "api/health", timeout=1.5, trust_env=False).status_code == 200
    except Exception:
        return False


def port_free() -> bool:
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", PORT)) != 0


def start_server():
    import server
    cfg = uvicorn.Config(server.app, host="127.0.0.1", port=PORT, log_level="warning")
    uvicorn.Server(cfg).run()


def open_edge_app():
    candidates = []
    if sys.platform == "win32":
        for env_key in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
            base = os.environ.get(env_key)
            if not base:
                continue
            candidates.extend([
                Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
                Path(base) / "Google" / "Chrome" / "Application" / "chrome.exe",
            ])
    elif sys.platform == "darwin":
        candidates.extend([
            Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            Path("/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"),
        ])
    for p in candidates:
        if p.exists():
            prof = DATA_DIR / "browser-profile"
            prof.mkdir(parents=True, exist_ok=True)
            subprocess.Popen([str(p), f"--app={URL}", "--window-size=1440,900", f"--user-data-dir={prof}"])
            return True
    return False


def main():
    set_windows_app_id()
    if port_free():
        threading.Thread(target=start_server, daemon=True).start()
    for _ in range(60):
        if alive():
            break
        time.sleep(0.25)
    try:
        import webview
        webview.create_window(
            TITLE,
            URL,
            width=1440,
            height=900,
            min_size=(1100, 700),
            background_color="#000000",
        )
        start_kwargs = {}
        if sys.platform != "darwin" and ICON_PATH.exists() and "icon" in inspect.signature(webview.start).parameters:
            start_kwargs["icon"] = str(ICON_PATH)
        webview.start(**start_kwargs)
        os._exit(0)
    except Exception:
        if open_edge_app():
            while True:
                time.sleep(3600)
        else:
            import webbrowser
            webbrowser.open(URL)
            while True:
                time.sleep(3600)


if __name__ == "__main__":
    main()
