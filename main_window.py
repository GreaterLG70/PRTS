# -*- coding: utf-8 -*-
import os
import json
import logging
import configparser
import uuid
import webbrowser

from PyQt5.QtWidgets import (
    QMainWindow, QWidget, QVBoxLayout, QHBoxLayout, QLabel,
    QPushButton, QFrame, QLineEdit, QMessageBox, QApplication,
    QMenuBar, QMenu, QAction
)
from PyQt5.QtCore import Qt, QTimer
from PyQt5.QtGui import QFont, QPalette, QBrush, QPixmap, QIcon

from websocket_client import PRTSWebSocketClient
from system_tools import (
    clean_temp_files, clear_dns_cache, schedule_shutdown,
    shutdown_now, cancel_shutdown, CountdownDialog,
    show_system_info_dialog, show_network_dialog, show_power_dialog
)
from utils import resource_path

logger = logging.getLogger("PRTS")
CONFIG_FILE = os.path.join(os.path.expanduser("~"), ".prts_config.ini")

class MainWindow(QMainWindow):
    def __init__(self, username=None, bound_client_id=None):
        super().__init__()
        self.username = username
        self.bound_client_id = bound_client_id

        self.config = configparser.ConfigParser()
        self.load_config()

        self.ws_client = None
        self.init_ui()
        self.init_menu()
        self.init_websocket()

    def load_config(self):
        if os.path.exists(CONFIG_FILE):
            self.config.read(CONFIG_FILE)
        else:
            self.config["server"] = {"url": "ws://8.153.36.132:8765"}
            self.config["client"] = {"id": str(uuid.uuid4())}
            with open(CONFIG_FILE, "w") as f:
                self.config.write(f)
        if not self.config.has_option("client", "id"):
            self.config.set("client", "id", str(uuid.uuid4()))
            with open(CONFIG_FILE, "w") as f:
                self.config.write(f)

    def init_ui(self):
        self.setWindowTitle("PRTS")

        # 设置窗口图标
        icon_path = resource_path("prtscl.ico")
        if os.path.exists(icon_path):
            self.setWindowIcon(QIcon(icon_path))

        # ---------- 背景图片缩放至 30% ----------
        bg_path = resource_path("prts.png")
        if os.path.exists(bg_path):
            original_pixmap = QPixmap(bg_path)
            target_width = int(original_pixmap.width() * 0.3)
            target_height = int(original_pixmap.height() * 0.3)
            scaled_pixmap = original_pixmap.scaled(
                target_width, target_height,
                Qt.KeepAspectRatio, Qt.SmoothTransformation
            )
            self.setFixedSize(target_width, target_height)

            palette = QPalette()
            palette.setBrush(QPalette.Window, QBrush(scaled_pixmap))
            self.setPalette(palette)
        else:
            self.setFixedSize(550, 600)
            self.setStyleSheet("background-color: #f5f7fa;")

        central_widget = QWidget()
        self.setCentralWidget(central_widget)
        main_layout = QVBoxLayout(central_widget)
        main_layout.setAlignment(Qt.AlignCenter)
        main_layout.setContentsMargins(0, 0, 0, 0)

        # 自适应卡片尺寸
        card_width = int(self.width() * 0.35)
        card_height = int(self.height() * 0.70)

        card = QFrame()
        card.setObjectName("card")
        card.setFixedSize(card_width, card_height)
        card.setStyleSheet("""
            QFrame#card {
                background-color: rgba(255, 255, 255, 0.85);
                border-radius: 30px;
            }
        """)
        card_layout = QVBoxLayout(card)
        card_layout.setAlignment(Qt.AlignTop)
        card_layout.setSpacing(15)
        card_layout.setContentsMargins(25, 25, 25, 25)

        # 标题
        title = QLabel("PRTS")
        title.setFont(QFont("微软雅黑", 22, QFont.Bold))
        title.setAlignment(Qt.AlignCenter)
        title.setStyleSheet("color: #2c3e50;")
        card_layout.addWidget(title)

        # 信息栏
        info_frame = QFrame()
        info_layout = QHBoxLayout(info_frame)
        info_layout.setContentsMargins(0, 0, 0, 0)

        user_label = QLabel(f"👤 {self.username or '未登录'}")
        user_label.setFont(QFont("微软雅黑", 10))
        user_label.setStyleSheet("color: #7f8c8d;")
        info_layout.addWidget(user_label, alignment=Qt.AlignLeft)

        self.status_label = QLabel("连接中...")
        self.status_label.setFont(QFont("微软雅黑", 10))
        self.status_label.setStyleSheet("color: #f39c12;")
        info_layout.addWidget(self.status_label, alignment=Qt.AlignRight)

        card_layout.addWidget(info_frame)

        uid_short = self.config.get("client", "id")
        uid_label = QLabel(f"🆔 {uid_short}")
        uid_label.setFont(QFont("微软雅黑", 9))
        uid_label.setStyleSheet("color: #95a5a6;")
        uid_label.setAlignment(Qt.AlignLeft)
        card_layout.addWidget(uid_label)

        # 分隔线
        line = QFrame()
        line.setFrameShape(QFrame.HLine)
        line.setStyleSheet("background-color: #bdc3c7; max-height: 1px;")
        card_layout.addWidget(line)

        # 功能按钮
        func_frame = QFrame()
        func_layout = QHBoxLayout(func_frame)
        func_layout.setSpacing(20)

        clean_btn = QPushButton("🧹 清理临时文件")
        clean_btn.setFont(QFont("微软雅黑", 11))
        clean_btn.setStyleSheet(self._button_style("#3498db"))
        clean_btn.clicked.connect(self.do_clean_temp)
        func_layout.addWidget(clean_btn)

        dns_btn = QPushButton("🌐 刷新 DNS 缓存")
        dns_btn.setFont(QFont("微软雅黑", 11))
        dns_btn.setStyleSheet(self._button_style("#2ecc71"))
        dns_btn.clicked.connect(self.do_clear_dns)
        func_layout.addWidget(dns_btn)

        card_layout.addWidget(func_frame)

        # 关机控制区域
        shutdown_group = QFrame()
        shutdown_group.setObjectName("shutdownGroup")
        shutdown_group.setStyleSheet("""
            QFrame#shutdownGroup {
                background-color: rgba(236, 240, 241, 0.6);
                border-radius: 20px;
                padding: 15px;
            }
        """)
        shutdown_layout = QVBoxLayout(shutdown_group)

        timer_layout = QHBoxLayout()
        timer_layout.setSpacing(10)
        timer_label = QLabel("定时关机(分钟):")
        timer_label.setFont(QFont("微软雅黑", 10))
        timer_layout.addWidget(timer_label)

        self.minutes_edit = QLineEdit()
        self.minutes_edit.setFixedWidth(80)
        self.minutes_edit.setFont(QFont("微软雅黑", 11))
        self.minutes_edit.setStyleSheet("""
            QLineEdit {
                border: 1px solid #ddd;
                border-radius: 10px;
                padding: 6px;
                background-color: rgba(255,255,255,0.9);
            }
        """)
        timer_layout.addWidget(self.minutes_edit)

        set_btn = QPushButton("设置")
        set_btn.setStyleSheet(self._button_style("#f39c12"))
        set_btn.clicked.connect(self.do_schedule)
        timer_layout.addWidget(set_btn)

        cancel_btn = QPushButton("取消")
        cancel_btn.setStyleSheet(self._button_style("#95a5a6"))
        cancel_btn.clicked.connect(self.do_cancel_shutdown)
        timer_layout.addWidget(cancel_btn)

        shutdown_layout.addLayout(timer_layout)

        shutdown_btn = QPushButton("⚠️ 立即关机")
        shutdown_btn.setFont(QFont("微软雅黑", 13, QFont.Bold))
        shutdown_btn.setStyleSheet("""
            QPushButton {
                background-color: #e74c3c;
                color: white;
                border-radius: 20px;
                padding: 15px;
            }
            QPushButton:hover { background-color: #c0392b; }
            QPushButton:pressed { background-color: #a93226; }
        """)
        shutdown_btn.clicked.connect(self.do_shutdown_now)
        shutdown_layout.addWidget(shutdown_btn)

        card_layout.addWidget(shutdown_group)

        # 底部按钮
        bottom_layout = QHBoxLayout()
        uid_btn = QPushButton("📋 查看 UID")
        uid_btn.setStyleSheet(self._button_style("#3498db", outlined=True))
        uid_btn.clicked.connect(self.show_uid)
        bottom_layout.addWidget(uid_btn)

        bind_btn = QPushButton("🔗 绑定账号")
        bind_btn.setStyleSheet(self._button_style("#2ecc71", outlined=True))
        bind_btn.clicked.connect(self.show_bind_window)
        bottom_layout.addWidget(bind_btn)

        card_layout.addLayout(bottom_layout)

        server_label = QLabel("survoid.top")
        server_label.setFont(QFont("微软雅黑", 8))
        server_label.setStyleSheet("color: #95a5a6;")
        server_label.setAlignment(Qt.AlignCenter)
        card_layout.addWidget(server_label)

        main_layout.addWidget(card)

        self.status_timer = QTimer()
        self.status_timer.timeout.connect(self.update_status)
        self.status_timer.start(1000)

    def _button_style(self, color, outlined=False):
        if outlined:
            return f"""
                QPushButton {{
                    background-color: transparent;
                    color: {color};
                    border: 1px solid {color};
                    border-radius: 12px;
                    padding: 8px 12px;
                }}
                QPushButton:hover {{ background-color: {color}22; }}
                QPushButton:pressed {{ background-color: {color}44; }}
            """
        else:
            return f"""
                QPushButton {{
                    background-color: {color};
                    color: white;
                    border-radius: 12px;
                    padding: 10px;
                }}
                QPushButton:hover {{ background-color: {self._darken(color)}; }}
                QPushButton:pressed {{ background-color: {self._darken(color, 0.8)}; }}
            """

    def _darken(self, hex_color, factor=0.85):
        return hex_color

    def init_menu(self):
        """重新设计的菜单栏：去掉与卡片重复的功能，加三个系统管理菜单。

        原菜单问题：「查看 UID」「绑定账号」与主界面卡片按钮完全重复。
        新菜单改为系统管理功能，卡片保留常用操作，职责分离不重复。
        """
        menubar = self.menuBar()
        menubar.setStyleSheet("""
            QMenuBar {
                background-color: rgba(255,255,255,0.92);
                border-bottom: 1px solid #e0e0e0;
                padding: 2px 8px;
            }
            QMenuBar::item {
                background: transparent;
                padding: 6px 14px;
                border-radius: 6px;
                color: #2c3e50;
                font-size: 13px;
            }
            QMenuBar::item:selected {
                background-color: #ecf0f1;
            }
            QMenu {
                background-color: white;
                border: 1px solid #e0e0e0;
                border-radius: 8px;
                padding: 6px;
            }
            QMenu::item {
                padding: 8px 30px 8px 20px;
                border-radius: 6px;
                color: #2c3e50;
            }
            QMenu::item:selected {
                background-color: #3498db;
                color: white;
            }
            QMenu::separator {
                height: 1px;
                background: #ecf0f1;
                margin: 4px 10px;
            }
        """)

        # ---------- 系统管理菜单 ----------
        sys_menu = menubar.addMenu("  系统管理  ")

        sys_info_action = QAction("📊  系统信息", self)
        sys_info_action.triggered.connect(lambda: show_system_info_dialog(self))
        sys_menu.addAction(sys_info_action)

        power_action = QAction("⚡  电源管理", self)
        power_action.triggered.connect(lambda: show_power_dialog(self))
        sys_menu.addAction(power_action)

        sys_menu.addSeparator()

        network_action = QAction("🌐  网络诊断", self)
        network_action.triggered.connect(lambda: show_network_dialog(self))
        sys_menu.addAction(network_action)

        # ---------- 工具菜单 ----------
        tool_menu = menubar.addMenu("  实用工具  ")

        clean_action = QAction("🧹  清理临时文件", self)
        clean_action.triggered.connect(self.do_clean_temp)
        tool_menu.addAction(clean_action)

        dns_action = QAction("🌐  刷新 DNS 缓存", self)
        dns_action.triggered.connect(self.do_clear_dns)
        tool_menu.addAction(dns_action)

        tool_menu.addSeparator()

        uid_action = QAction("📋  查看 / 复制 UID", self)
        uid_action.triggered.connect(self.show_uid)
        tool_menu.addAction(uid_action)

        # ---------- 帮助菜单 ----------
        help_menu = menubar.addMenu("  帮助  ")

        open_web_action = QAction("🖥️  打开远程控制页面", self)
        open_web_action.triggered.connect(
            lambda: webbrowser.open('https://survoid.top/prts-web/index.html'))
        help_menu.addAction(open_web_action)

        help_menu.addSeparator()

        about_action = QAction("ℹ️  关于 PRTS", self)
        about_action.triggered.connect(lambda: QMessageBox.about(
            self, "关于 PRTS",
            "<h3>PRTS 远程控制工具</h3>"
            "<p>版本: 2.1.0</p>"
            "<p>开发者: survoid.top</p>"
            "<p>官网: <a href='https://survoid.top'>survoid.top</a></p>"
            "<p style='color:#7f8c8d;'>远程关机 · 系统管理 · 网络工具</p>"
        ))
        help_menu.addAction(about_action)

    def init_websocket(self):
        self.ws_client = PRTSWebSocketClient(
            server_url=self.config.get("server", "url", fallback="ws://8.153.36.132:8765"),
            client_id=self.config.get("client", "id")
        )
        self.ws_client.connected.connect(self.on_ws_connected)
        self.ws_client.disconnected.connect(self.on_ws_disconnected)
        self.ws_client.shutdown_triggered.connect(self.handle_shutdown)
        self.ws_client.start()

    def on_ws_connected(self):
        self.status_label.setText("✅ 已连接")
        self.status_label.setStyleSheet("color: #27ae60;")

    def on_ws_disconnected(self):
        self.status_label.setText("❌ 未连接")
        self.status_label.setStyleSheet("color: #e74c3c;")

    def update_status(self):
        pass

    def handle_shutdown(self, delay, message):
        if delay == 0:
            reply = QMessageBox.question(self, "远程关机", "收到立即关机指令，是否执行？",
                                         QMessageBox.Yes | QMessageBox.No)
            if reply == QMessageBox.Yes:
                shutdown_now()
        else:
            dlg = CountdownDialog(delay, message, self)
            dlg.exec_()

    def do_clean_temp(self):
        result = clean_temp_files()
        QMessageBox.information(self, "清理结果", result)

    def do_clear_dns(self):
        result = clear_dns_cache()
        QMessageBox.information(self, "DNS 缓存", result)

    def do_schedule(self):
        try:
            mins = int(self.minutes_edit.text())
            schedule_shutdown(mins)
            QMessageBox.information(self, "定时关机", f"系统将在 {mins} 分钟后关机")
        except ValueError:
            QMessageBox.warning(self, "错误", "请输入有效的分钟数")

    def do_cancel_shutdown(self):
        cancel_shutdown()
        QMessageBox.information(self, "取消定时", "已取消定时关机")

    def do_shutdown_now(self):
        reply = QMessageBox.question(self, "确认关机", "确定要立即关闭计算机吗？",
                                     QMessageBox.Yes | QMessageBox.No)
        if reply == QMessageBox.Yes:
            shutdown_now()

    def show_uid(self):
        uid = self.config.get("client", "id")
        msg = QMessageBox(self)
        msg.setWindowTitle("我的 UID")
        msg.setText(f"您的电脑唯一标识符 (UID):\n\n{uid}")
        copy_btn = msg.addButton("复制", QMessageBox.ActionRole)
        copy_btn.clicked.connect(lambda: QApplication.clipboard().setText(uid))
        msg.exec_()

    def show_bind_window(self):
        if not self.username:
            QMessageBox.warning(self, "错误", "请先登录")
            return
        reply = QMessageBox.question(self, "绑定账号",
                                     f"当前登录用户: {self.username}\n\n确认将本机UID与您的账号绑定吗？",
                                     QMessageBox.Yes | QMessageBox.No)
        if reply == QMessageBox.Yes:
            if self.ws_client and self.ws_client.is_connected:
                self.ws_client.send({
                    "action": "bind_client",
                    "username": self.username,
                    "client_id": self.config.get("client", "id")
                })
                QMessageBox.information(self, "提示", "绑定请求已发送")
                logger.info(f"请求绑定账号: {self.username} -> {self.config.get('client', 'id')[:8]}...")
            else:
                QMessageBox.warning(self, "连接断开", "与服务器连接已断开，无法绑定")

    def closeEvent(self, event):
        if self.ws_client:
            self.ws_client.stop()
        event.accept()