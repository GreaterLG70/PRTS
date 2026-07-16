# -*- coding: utf-8 -*-
"""PRTS 登录窗口 - 白底透明 + 圆框图标 + 回车登录。"""
import os
import json
import logging
import configparser
import base64
import websocket

from PyQt5.QtWidgets import (
    QApplication, QWidget, QVBoxLayout, QLabel,
    QLineEdit, QPushButton, QCheckBox, QMessageBox, QFrame
)
from PyQt5.QtCore import Qt, QThread, pyqtSignal
from PyQt5.QtGui import QFont, QIcon, QPixmap, QPainter, QBitmap

from utils import resource_path

logger = logging.getLogger("PRTS")
CONFIG_FILE = "config.ini"


class WebSocketThread(QThread):
    connected = pyqtSignal()
    error = pyqtSignal(str)

    def __init__(self, server_url):
        super().__init__()
        self.server_url = server_url
        self.ws = None

    def run(self):
        try:
            self.ws = websocket.WebSocket()
            self.ws.connect(self.server_url, timeout=5)
            self.connected.emit()
        except Exception as e:
            self.error.emit(str(e))


class LoginWindow(QWidget):
    login_success_signal = pyqtSignal(str, str)

    def __init__(self, server_url="ws://8.153.36.132:8765"):
        super().__init__()
        self.server_url = server_url
        self.ws = None
        self.ws_thread = None
        self.username = None
        self.bound_client_id = None
        self.config = configparser.ConfigParser()
        self.load_config()
        self.init_ui()
        self.connect_websocket()

    def load_config(self):
        if os.path.exists(CONFIG_FILE):
            self.config.read(CONFIG_FILE)
        else:
            self.config["server"] = {"url": self.server_url}
            self.config["client"] = {}
            self.config["login"] = {}
            with open(CONFIG_FILE, "w") as f:
                self.config.write(f)

    def encrypt_password(self, password):
        from cryptography.fernet import Fernet
        key = Fernet.generate_key()
        cipher = Fernet(key)
        encrypted = cipher.encrypt(password.encode())
        return base64.b64encode(key + b"::" + encrypted).decode()

    def decrypt_password(self, encrypted_str):
        from cryptography.fernet import Fernet
        try:
            data = base64.b64decode(encrypted_str)
            key, encrypted = data.split(b"::", 1)
            cipher = Fernet(key)
            return cipher.decrypt(encrypted).decode()
        except Exception:
            return ""

    def save_login_info(self, username, password, remember):
        self.config["login"]["username"] = username
        if remember:
            self.config["login"]["password"] = self.encrypt_password(password)
        else:
            if self.config.has_option("login", "password"):
                self.config.remove_option("login", "password")
        with open(CONFIG_FILE, "w") as f:
            self.config.write(f)

    def init_ui(self):
        self.setWindowTitle("PRTS 登录")
        self.setFixedSize(360, 460)
        self.setStyleSheet("background-color: rgba(245, 247, 250, 0.92);")

        ico_path = resource_path("prtscl.ico")
        if os.path.exists(ico_path):
            self.setWindowIcon(QIcon(ico_path))

        layout = QVBoxLayout(self)
        layout.setContentsMargins(36, 36, 36, 28)
        layout.setSpacing(0)
        layout.setAlignment(Qt.AlignTop)

        # 圆框图标（中心偏上）
        icon_label = QLabel()
        icon_label.setFixedSize(72, 72)
        icon_label.setAlignment(Qt.AlignCenter)
        icon_path = resource_path("prtscl.ico")
        if os.path.exists(icon_path):
            pixmap = QPixmap(icon_path)
            if not pixmap.isNull():
                # 圆形裁剪
                size = 72
                scaled = pixmap.scaled(size, size, Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation)
                mask = QBitmap(size, size)
                mask.fill(Qt.color0)
                p = QPainter(mask)
                p.setRenderHint(QPainter.Antialiasing)
                p.setBrush(Qt.color1)
                p.drawEllipse(0, 0, size, size)
                p.end()
                scaled.setMask(mask)
                icon_label.setPixmap(scaled)
        icon_label.setStyleSheet(
            "QLabel { background-color: white; border-radius: 36px;"
            " border: 2px solid rgba(52, 152, 219, 0.3); }"
        )
        layout.addWidget(icon_label, alignment=Qt.AlignCenter)

        layout.addSpacing(12)

        # 标题
        title = QLabel("PRTS")
        title.setFont(QFont("Microsoft YaHei UI", 18, QFont.Bold))
        title.setStyleSheet("color: #2c3e50;")
        title.setAlignment(Qt.AlignCenter)
        layout.addWidget(title)

        sub = QLabel("我会一直看着你")
        sub.setFont(QFont("Microsoft YaHei UI", 9))
        sub.setStyleSheet("color: #95a5a6;")
        sub.setAlignment(Qt.AlignCenter)
        layout.addWidget(sub)

        layout.addSpacing(24)

        # 用户名
        self.user_edit = QLineEdit()
        self.user_edit.setPlaceholderText("用户名")
        self.user_edit.setFont(QFont("Microsoft YaHei UI", 11))
        self.user_edit.setFixedHeight(38)
        self.user_edit.setStyleSheet(
            "QLineEdit { background-color: white; border: 1px solid #ddd;"
            " border-radius: 8px; padding: 4px 12px; color: #2c3e50; }"
            "QLineEdit:focus { border-color: #3498db; }"
        )
        layout.addWidget(self.user_edit)

        layout.addSpacing(10)

        # 密码
        self.pwd_edit = QLineEdit()
        self.pwd_edit.setPlaceholderText("密码")
        self.pwd_edit.setEchoMode(QLineEdit.Password)
        self.pwd_edit.setFont(QFont("Microsoft YaHei UI", 11))
        self.pwd_edit.setFixedHeight(38)
        self.pwd_edit.setStyleSheet(
            "QLineEdit { background-color: white; border: 1px solid #ddd;"
            " border-radius: 8px; padding: 4px 12px; color: #2c3e50; }"
            "QLineEdit:focus { border-color: #3498db; }"
        )
        # 回车键直接登录
        self.pwd_edit.returnPressed.connect(self.do_login)
        self.user_edit.returnPressed.connect(self.do_login)
        layout.addWidget(self.pwd_edit)

        layout.addSpacing(8)

        # 记住密码
        self.remember_check = QCheckBox("记住密码")
        self.remember_check.setFont(QFont("Microsoft YaHei UI", 9))
        self.remember_check.setStyleSheet("color: #7f8c8d;")
        layout.addWidget(self.remember_check)

        # 自动填充
        if self.config.has_option("login", "username"):
            self.user_edit.setText(self.config.get("login", "username"))
            if self.config.has_option("login", "password"):
                pwd = self.decrypt_password(self.config.get("login", "password"))
                self.pwd_edit.setText(pwd)
                self.remember_check.setChecked(True)

        layout.addSpacing(16)

        # 登录按钮
        self.login_btn = QPushButton("登 录")
        self.login_btn.setFont(QFont("Microsoft YaHei UI", 12, QFont.Bold))
        self.login_btn.setFixedHeight(40)
        self.login_btn.setCursor(Qt.PointingHandCursor)
        self.login_btn.setStyleSheet(
            "QPushButton { background-color: #3498db; color: white; border: none; border-radius: 8px; }"
            "QPushButton:hover { background-color: #2980b9; }"
            "QPushButton:pressed { background-color: #1c5980; }"
        )
        self.login_btn.clicked.connect(self.do_login)
        layout.addWidget(self.login_btn)

        layout.addSpacing(8)

        # 注册按钮
        self.register_btn = QPushButton("注 册")
        self.register_btn.setFont(QFont("Microsoft YaHei UI", 10))
        self.register_btn.setFixedHeight(34)
        self.register_btn.setCursor(Qt.PointingHandCursor)
        self.register_btn.setStyleSheet(
            "QPushButton { background-color: transparent; color: #7f8c8d;"
            " border: 1px solid #ddd; border-radius: 8px; }"
            "QPushButton:hover { border-color: #3498db; color: #3498db; }"
        )
        self.register_btn.clicked.connect(self.do_register)
        layout.addWidget(self.register_btn)

        layout.addStretch()

        # 状态
        self.status_label = QLabel("正在连接服务器...")
        self.status_label.setFont(QFont("Microsoft YaHei UI", 9))
        self.status_label.setStyleSheet("color: #95a5a6;")
        self.status_label.setAlignment(Qt.AlignCenter)
        layout.addWidget(self.status_label)

    def connect_websocket(self):
        self.ws_thread = WebSocketThread(self.server_url)
        self.ws_thread.connected.connect(self.on_ws_connected)
        self.ws_thread.error.connect(self.on_ws_error)
        self.ws_thread.start()

    def on_ws_connected(self):
        self.ws = self.ws_thread.ws
        self.status_label.setText("✓ 服务器已连接")
        self.status_label.setStyleSheet("color: #27ae60;")
        logger.info("登录窗口连接服务器成功")

    def on_ws_error(self, err_msg):
        self.status_label.setText("✗ 无法连接服务器")
        self.status_label.setStyleSheet("color: #e74c3c;")
        logger.error("登录窗口连接失败: " + err_msg)

    def do_login(self):
        username = self.user_edit.text().strip()
        password = self.pwd_edit.text()
        if not username or not password:
            return
        if not self.ws:
            QMessageBox.warning(self, "提示", "未连接到服务器")
            return
        try:
            self.ws.send(json.dumps({"action": "login", "username": username, "password": password}))
            resp = self.ws.recv()
            data = json.loads(resp)
            if data.get("success"):
                logger.info("用户 " + username + " 登录成功")
                self.username = username
                self.bound_client_id = data.get("bound_client_id")
                self.save_login_info(username, password, self.remember_check.isChecked())
                self.close()
                self.login_success_signal.emit(username, self.bound_client_id or "")
            else:
                QMessageBox.critical(self, "登录失败", data.get("error", "未知错误"))
        except Exception as e:
            QMessageBox.critical(self, "错误", "登录请求失败: " + str(e))

    def do_register(self):
        username = self.user_edit.text().strip()
        password = self.pwd_edit.text()
        if not username or not password:
            return
        if not self.ws:
            QMessageBox.warning(self, "提示", "未连接到服务器")
            return
        try:
            self.ws.send(json.dumps({"action": "register_user", "username": username, "password": password}))
            resp = self.ws.recv()
            data = json.loads(resp)
            if data.get("success"):
                QMessageBox.information(self, "注册成功", "注册成功，请登录")
            else:
                QMessageBox.critical(self, "注册失败", data.get("result", "未知错误"))
        except Exception as e:
            QMessageBox.critical(self, "错误", "注册请求失败: " + str(e))

    def closeEvent(self, event):
        if self.ws:
            self.ws.close()
        event.accept()
