# -*- coding: utf-8 -*-
import sys
import os
import logging
import time
import ctypes
from PyQt5.QtWidgets import QApplication
from PyQt5.QtGui import QIcon
from login_window import LoginWindow
from main_window import MainWindow
from utils import resource_path

# ---------- UAC 管理员权限提权 ----------
def is_admin():
    """检查当前是否有管理员权限。"""
    try:
        return ctypes.windll.shell32.IsUserAnAdmin()
    except Exception:
        return False

def run_as_admin():
    """以管理员权限重启程序。如果当前已经是管理员则直接返回 True。"""
    if is_admin():
        return True
    # 弹出 UAC 提示，以管理员权限重新启动
    try:
        script = os.path.abspath(__file__)
        params = '"{}"'.format(script)
        if len(sys.argv) > 1:
            params += " " + " ".join(sys.argv[1:])
        ctypes.windll.shell32.ShellExecuteW(
            None, "runas", sys.executable, params, None, 1
        )
        sys.exit(0)
    except Exception:
        return False

# ---------- 日志文件夹管理 ----------
LOG_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'logs')
if not os.path.exists(LOG_DIR):
    os.makedirs(LOG_DIR)

def clean_old_logs():
    """删除logs文件夹中7天前的.log文件"""
    now = time.time()
    for fname in os.listdir(LOG_DIR):
        if fname.endswith('.log'):
            fpath = os.path.join(LOG_DIR, fname)
            if os.path.isfile(fpath):
                mtime = os.path.getmtime(fpath)
                if now - mtime > 7 * 24 * 3600:
                    try:
                        os.remove(fpath)
                    except OSError:
                        pass

clean_old_logs()

# ---------- 日志配置 ----------
LOG_FILE = os.path.join(LOG_DIR, 'prts.log')
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler(LOG_FILE, encoding='utf-8'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger("PRTS")

if __name__ == "__main__":
    # v2.2：启动时获取管理员权限（后台占用检查和强制删除需要）
    run_as_admin()

    app = QApplication(sys.argv)

    # 设置应用程序全局图标（影响任务栏）
    icon_path = resource_path("prtscl.ico")
    if os.path.exists(icon_path):
        app.setWindowIcon(QIcon(icon_path))

    login = LoginWindow()
    login.show()

    def on_login_success(username, bound_client_id):
        global main_win
        main_win = MainWindow(username, bound_client_id)
        main_win.show()
        login.close()

    login.login_success_signal.connect(on_login_success)
    sys.exit(app.exec_())