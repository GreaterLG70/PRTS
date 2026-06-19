# -*- coding: utf-8 -*-
import sys
import os
import logging
import time
from PyQt5.QtWidgets import QApplication
from PyQt5.QtGui import QIcon
from login_window import LoginWindow
from main_window import MainWindow
from utils import resource_path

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