# -*- coding: utf-8 -*-
"""PRTS v2.2 主窗口 - 左上角头像 + 简洁侧栏 + 作者首页 + 深色/白天切换。"""
import os
import json
import logging
import configparser
import uuid
import webbrowser
import shutil

from PyQt5.QtWidgets import (
    QMainWindow, QWidget, QVBoxLayout, QHBoxLayout, QLabel,
    QPushButton, QFrame, QLineEdit, QMessageBox, QApplication,
    QListWidget, QListWidgetItem, QStackedWidget, QFileDialog,
    QTextEdit, QMenu, QAction, QGraphicsDropShadowEffect
)
from PyQt5.QtCore import Qt, QTimer, QSize, pyqtSignal
from PyQt5.QtGui import QFont, QPalette, QBrush, QPixmap, QIcon, QPainter, QBitmap, QColor, QPen, QBrush as QGuiBrush

from websocket_client import PRTSWebSocketClient
from system_tools import (
    clean_temp_files, clear_dns_cache, schedule_shutdown,
    shutdown_now, cancel_shutdown, CountdownDialog,
    show_system_info_dialog, show_network_dialog, show_power_dialog
)
from network_monitor import NetworkMonitorDialog
from process_monitor import ProcessMonitorDialog
from junk_cleaner import JunkCleanerDialog
from utils import resource_path

logger = logging.getLogger("PRTS")
CONFIG_FILE = os.path.join(os.path.expanduser("~"), ".prts_config.ini")
DATA_DIR = os.path.join(os.path.expanduser("~"), ".prts")
AVATAR_FILE = os.path.join(DATA_DIR, "avatar.png")
PROFILE_CACHE = os.path.join(DATA_DIR, "profile.json")

# 配色方案（半透明背景提高不透明度，确保文字可读）
THEMES = {
    "dark": {
        "bg": "#0d1117", "sidebar_bg": "rgba(22, 27, 34, 0.93)",
        "card_bg": "rgba(22, 27, 34, 0.90)", "text": "#e6edf3",
        "subtext": "#9da7b3", "border": "#30363d", "accent": "#58a6ff",
        "accent_hover": "#79b8ff", "btn_bg": "#1f6feb",
    },
    "light": {
        "bg": "#f0f4fa", "sidebar_bg": "rgba(255, 255, 255, 0.93)",
        "card_bg": "rgba(255, 255, 255, 0.90)", "text": "#2c3e50",
        "subtext": "#5a6a7a", "border": "#d0d7de", "accent": "#3498db",
        "accent_hover": "#5dade2", "btn_bg": "#3498db",
    }
}


class AvatarWidget(QWidget):
    """圆形头像组件：paintEvent 画真圆，signal 处理点击（无 SIP 隐患）。"""
    clicked = pyqtSignal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setFixedSize(56, 56)
        self.setCursor(Qt.PointingHandCursor)
        self._pixmap = None
        self._text = ""
        self._bg_color = "#58a6ff"
        self._text_color = "white"

    def setAvatarPixmap(self, pixmap):
        self._pixmap = pixmap
        self._text = ""
        self.update()

    def setAvatarText(self, text, bg_color, text_color="white"):
        self._text = text
        self._bg_color = bg_color
        self._text_color = text_color
        self._pixmap = None
        self.update()

    def mousePressEvent(self, event):
        self.clicked.emit()

    def paintEvent(self, event):
        from PyQt5.QtGui import QPainterPath
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        s = 56
        # 圆形背景
        painter.setBrush(QGuiBrush(QColor(self._bg_color)))
        painter.setPen(QPen(QColor(255, 255, 255, 80), 2))
        painter.drawEllipse(1, 1, s - 2, s - 2)
        if self._pixmap and not self._pixmap.isNull():
            # 圆形裁剪后画图片
            path = QPainterPath()
            path.addEllipse(0, 0, s, s)
            painter.setClipPath(path)
            scaled = self._pixmap.scaled(s, s, Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation)
            painter.drawPixmap(0, 0, scaled)
        elif self._text:
            painter.setPen(QColor(self._text_color))
            painter.setFont(QFont("Microsoft YaHei UI", 22, QFont.Bold))
            painter.drawText(self.rect(), Qt.AlignCenter, self._text)


class MainWindow(QMainWindow):
    def __init__(self, username=None, bound_client_id=None):
        super().__init__()
        self.username = username
        self.bound_client_id = bound_client_id
        self.config = configparser.ConfigParser()
        self.load_config()
        self.ws_client = None
        self.profile_data = {}
        self.theme = "dark"  # 默认深色
        self._init_dirs()
        self.init_ui()
        self.init_websocket()
        QTimer.singleShot(1500, self.load_profile_from_server)

    def _init_dirs(self):
        if not os.path.exists(DATA_DIR):
            os.makedirs(DATA_DIR)

    def load_config(self):
        if os.path.exists(CONFIG_FILE):
            self.config.read(CONFIG_FILE)
        else:
            self.config["server"] = {"url": "ws://8.153.36.132:8765"}
            self.config["client"] = {"id": str(uuid.uuid4())}
            self.config["ui"] = {"theme": "dark"}
            with open(CONFIG_FILE, "w") as f:
                self.config.write(f)
        if not self.config.has_option("client", "id"):
            self.config.set("client", "id", str(uuid.uuid4()))
        # 确保 ui section 存在（旧配置文件可能没有）
        if not self.config.has_section("ui"):
            self.config.add_section("ui")
        if not self.config.has_option("ui", "theme"):
            self.config.set("ui", "theme", "dark")
        with open(CONFIG_FILE, "w") as f:
            self.config.write(f)
        self.theme = self.config.get("ui", "theme", fallback="dark")

    def _t(self, key):
        return THEMES[self.theme][key]

    def init_ui(self):
        self.setWindowTitle("PRTS")
        icon_path = resource_path("prtscl.ico")
        if os.path.exists(icon_path):
            self.setWindowIcon(QIcon(icon_path))

        # 背景图：预缩放缓存，用 paintEvent 绘制（不闪）
        bg_path = resource_path("prts.png")
        if os.path.exists(bg_path):
            pixmap = QPixmap(bg_path)
            w = min(pixmap.width(), 960)
            h = min(pixmap.height(), 640)
            self.setFixedSize(w, h)
            # 只缩放一次，缓存起来
            self._bg_pixmap = pixmap.scaled(w, h, Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation)
        else:
            self.setFixedSize(900, 640)
            self._bg_pixmap = None

        central = QWidget()
        self.setCentralWidget(central)
        main_layout = QHBoxLayout(central)
        main_layout.setContentsMargins(0, 0, 0, 0)
        main_layout.setSpacing(0)

        # ===== 左侧栏（含头像 + 导航） =====
        sidebar_widget = QWidget()
        sidebar_widget.setFixedWidth(180)
        sidebar_widget.setStyleSheet("background-color: " + self._t("sidebar_bg") + ";")
        sb_layout = QVBoxLayout(sidebar_widget)
        sb_layout.setContentsMargins(0, 0, 0, 0)
        sb_layout.setSpacing(0)

        # 顶部头像区
        avatar_area = QWidget()
        avatar_area.setFixedHeight(100)
        aa_layout = QVBoxLayout(avatar_area)
        aa_layout.setAlignment(Qt.AlignCenter)
        aa_layout.setSpacing(4)

        self.avatar_widget = AvatarWidget()
        self.avatar_widget.setToolTip("点击查看个人中心 / 设置")
        self.avatar_widget.clicked.connect(self.on_avatar_click)
        self._load_avatar()
        aa_layout.addWidget(self.avatar_widget, alignment=Qt.AlignCenter)

        self.sidebar_username = QLabel(self.username or "")
        self.sidebar_username.setFont(QFont("Microsoft YaHei UI", 9))
        self.sidebar_username.setStyleSheet("color: " + self._t("subtext") + ";")
        self.sidebar_username.setAlignment(Qt.AlignCenter)
        aa_layout.addWidget(self.sidebar_username)
        sb_layout.addWidget(avatar_area)

        # 导航列表
        self.nav_list = QListWidget()
        self.nav_list.setStyleSheet("""
            QListWidget { background: transparent; border: none; outline: none; padding: 8px; }
            QListWidget::item { padding: 10px 16px; border-radius: 8px; color: """ + self._t("text") + """; font-size: 13px; }
            QListWidget::item:hover { background-color: rgba(88, 166, 255, 0.12); }
            QListWidget::item:selected { background-color: """ + self._t("accent") + """; color: white; }
        """)
        nav_items = [
            ("🏠  首页", "home"),
            ("⏰  定时关机", "schedule"),
            ("🖥️  系统管理", "system"),
            ("🌐  网络工具", "network"),
            ("🔧  实用工具", "tools"),
        ]
        for text, name in nav_items:
            item = QListWidgetItem(text)
            item.setData(Qt.UserRole, name)
            self.nav_list.addItem(item)
        self.nav_list.setCurrentRow(0)
        self.nav_list.currentItemChanged.connect(self.on_nav_changed)
        sb_layout.addWidget(self.nav_list, 1)

        main_layout.addWidget(sidebar_widget)

        # ===== 右侧内容 =====
        self.content = QStackedWidget()
        self.content.setStyleSheet("background: transparent;")
        main_layout.addWidget(self.content, 1)

        # 首页 - 作者信息
        self.content.addWidget(self._build_home_page())
        # 定时关机
        self.content.addWidget(self._build_schedule_page())
        # 系统/网络/工具
        for name in ("system", "network", "tools"):
            self.content.addWidget(self._build_tool_page(name))

    def _build_home_page(self):
        """首页：作者信息卡片。"""
        page = QWidget()
        page.setStyleSheet("background: transparent;")
        layout = QVBoxLayout(page)
        layout.setContentsMargins(40, 40, 40, 40)
        layout.setSpacing(16)

        title = QLabel("关于开发者")
        title.setFont(QFont("Microsoft YaHei UI", 20, QFont.Bold))
        title.setStyleSheet("color: " + self._t("text") + ";")
        layout.addWidget(title)

        sub = QLabel("PRTS · 远程控制工具")
        sub.setFont(QFont("Microsoft YaHei UI", 11))
        sub.setStyleSheet("color: " + self._t("subtext") + ";")
        layout.addWidget(sub)
        layout.addSpacing(8)

        # 作者信息卡片
        card = QFrame()
        card.setStyleSheet("""
            QFrame { background-color: """ + self._t("card_bg") + """;
                     border-radius: 16px; border: 1px solid """ + self._t("border") + """; }
        """)
        cl = QVBoxLayout(card)
        cl.setSpacing(14)
        cl.setContentsMargins(28, 24, 28, 24)

        author = QLabel("牧歌")
        author.setFont(QFont("Microsoft YaHei UI", 18, QFont.Bold))
        author.setStyleSheet("color: " + self._t("text") + ";")
        cl.addWidget(author)

        motto = QLabel("我会一直看着你")
        motto.setFont(QFont("Microsoft YaHei UI", 10))
        motto.setStyleSheet("color: " + self._t("subtext") + "; font-style: italic;")
        cl.addWidget(motto)

        # 分隔线
        line = QFrame()
        line.setFrameShape(QFrame.HLine)
        line.setStyleSheet("background-color: " + self._t("border") + "; max-height: 1px;")
        cl.addWidget(line)

        # 链接列表
        links = [
            ("📺", "Bilibili", "https://space.bilibili.com/406215067"),
            ("💬", "QQ", "2315562507"),
            ("📦", "Gitee", "https://gitee.com/smooge/prts"),
            ("🌐", "个人博客", "https://survoid.top"),
        ]
        for icon, name, value in links:
            row = QHBoxLayout()
            row.setSpacing(12)
            lbl = QLabel(icon + "  " + name)
            lbl.setFont(QFont("Microsoft YaHei UI", 11))
            lbl.setStyleSheet("color: " + self._t("text") + ";")
            lbl.setFixedWidth(100)
            row.addWidget(lbl)

            if value.startswith("http"):
                # 用 QLabel 富文本链接 + setOpenExternalLinks（不会崩溃）
                val = QLabel('<a href="' + value + '" style="color:' + self._t("accent") + ';">' + value + '</a>')
                val.setTextFormat(Qt.RichText)
                val.setOpenExternalLinks(True)
                val.setFont(QFont("Consolas", 10))
                val.setStyleSheet("background: transparent;")
                val.setCursor(Qt.PointingHandCursor)
            else:
                # QQ 号：用按钮点击复制
                val = QPushButton(value)
                val.setFont(QFont("Consolas", 10))
                val.setCursor(Qt.PointingHandCursor)
                val.setStyleSheet(
                    "QPushButton { background: transparent; color: " + self._t("accent") +
                    "; border: none; text-decoration: underline; }"
                    "QPushButton:hover { color: " + self._t("accent_hover") + "; }"
                )
                val.clicked.connect(lambda checked, v=value: QApplication.clipboard().setText(v))
            row.addWidget(val)
            row.addStretch()
            cl.addLayout(row)

        # UID 信息
        line2 = QFrame()
        line2.setFrameShape(QFrame.HLine)
        line2.setStyleSheet("background-color: " + self._t("border") + "; max-height: 1px;")
        cl.addWidget(line2)

        uid_row = QHBoxLayout()
        uid_lbl = QLabel("🆔  本机 UID")
        uid_lbl.setFont(QFont("Microsoft YaHei UI", 10))
        uid_lbl.setStyleSheet("color: " + self._t("subtext") + ";")
        uid_row.addWidget(uid_lbl)
        uid_row.addStretch()
        uid_val = QLabel(self.config.get("client", "id")[:16] + "...")
        uid_val.setFont(QFont("Consolas", 9))
        uid_val.setStyleSheet("color: " + self._t("subtext") + ";")
        uid_row.addWidget(uid_val)
        copy_btn = QPushButton("复制")
        copy_btn.setFont(QFont("Microsoft YaHei UI", 9))
        copy_btn.setCursor(Qt.PointingHandCursor)
        copy_btn.setStyleSheet(
            "QPushButton { background: transparent; color: " + self._t("accent") +
            "; border: 1px solid " + self._t("border") + "; border-radius: 6px; padding: 4px 10px; }"
            "QPushButton:hover { background-color: " + self._t("accent") + "; color: white; }"
        )
        copy_btn.clicked.connect(self.show_uid)
        uid_row.addWidget(copy_btn)
        cl.addLayout(uid_row)

        layout.addWidget(card)
        layout.addStretch()

        # 状态栏
        status_row = QHBoxLayout()
        self.home_status = QLabel("连接中...")
        self.home_status.setFont(QFont("Consolas", 9))
        self.home_status.setStyleSheet("color: " + self._t("subtext") + ";")
        status_row.addWidget(self.home_status)
        status_row.addStretch()
        ver = QLabel("v2.2 · survoid.top")
        ver.setFont(QFont("Consolas", 8))
        ver.setStyleSheet("color: " + self._t("subtext") + ";")
        status_row.addWidget(ver)
        layout.addLayout(status_row)

        return page

    def _build_schedule_page(self):
        """定时关机页。"""
        page = QWidget()
        page.setStyleSheet("background: transparent;")
        layout = QVBoxLayout(page)
        layout.setContentsMargins(40, 40, 40, 40)
        layout.setSpacing(16)

        title = QLabel("定时关机")
        title.setFont(QFont("Microsoft YaHei UI", 18, QFont.Bold))
        title.setStyleSheet("color: " + self._t("text") + ";")
        layout.addWidget(title)
        layout.addSpacing(8)

        card = QFrame()
        card.setStyleSheet("QFrame { background-color: " + self._t("card_bg") + "; border-radius: 16px; border: 1px solid " + self._t("border") + "; }")
        cl = QVBoxLayout(card)
        cl.setSpacing(16)
        cl.setContentsMargins(28, 24, 28, 24)

        row = QHBoxLayout()
        lbl = QLabel("倒计时（分钟）")
        lbl.setFont(QFont("Microsoft YaHei UI", 12))
        lbl.setStyleSheet("color: " + self._t("text") + ";")
        row.addWidget(lbl)
        self.sched_input = QLineEdit("30")
        self.sched_input.setFixedWidth(80)
        self.sched_input.setFont(QFont("Consolas", 14))
        self.sched_input.setStyleSheet(
            "QLineEdit { background-color: " + self._t("bg") + "; border: 1px solid " + self._t("border") +
            "; border-radius: 8px; padding: 8px; color: " + self._t("text") + "; }"
        )
        row.addWidget(self.sched_input)
        row.addStretch()
        cl.addLayout(row)

        btn_row = QHBoxLayout()
        btn_row.setSpacing(10)
        b1 = QPushButton("设置定时")
        b1.setFont(QFont("Microsoft YaHei UI", 11))
        b1.setCursor(Qt.PointingHandCursor)
        b1.setStyleSheet(self._btn_style())
        b1.clicked.connect(self.do_schedule)
        btn_row.addWidget(b1)
        b2 = QPushButton("取消定时")
        b2.setFont(QFont("Microsoft YaHei UI", 11))
        b2.setCursor(Qt.PointingHandCursor)
        b2.setStyleSheet(self._btn_style(secondary=True))
        b2.clicked.connect(self.do_cancel_shutdown)
        btn_row.addWidget(b2)
        cl.addLayout(btn_row)

        cl.addSpacing(16)
        b3 = QPushButton("⚠️ 立即关机")
        b3.setFont(QFont("Microsoft YaHei UI", 13, QFont.Bold))
        b3.setCursor(Qt.PointingHandCursor)
        b3.setStyleSheet(
            "QPushButton { background-color: #e74c3c; color: white; border: none; border-radius: 10px; padding: 14px; }"
            "QPushButton:hover { background-color: #c0392b; }"
        )
        b3.clicked.connect(self.do_shutdown_now)
        cl.addWidget(b3)

        layout.addWidget(card)
        layout.addStretch()
        return page

    def _build_tool_page(self, name):
        """系统/网络/工具页：功能按钮列表。"""
        page = QWidget()
        page.setStyleSheet("background: transparent;")
        layout = QVBoxLayout(page)
        layout.setContentsMargins(40, 40, 40, 40)
        layout.setSpacing(16)

        titles = {
            "system": ("系统管理", [
                ("📊  系统信息", lambda: show_system_info_dialog(self)),
                ("📈  后台占用检查", lambda: ProcessMonitorDialog(self).exec_()),
                ("🧹  垃圾文件清理", lambda: JunkCleanerDialog(self).exec_()),
                ("⚡  电源管理", lambda: show_power_dialog(self)),
            ]),
            "network": ("网络工具", [
                ("📡  网络波动测试", lambda: NetworkMonitorDialog(self).exec_()),
                ("🌐  网络诊断", lambda: show_network_dialog(self)),
            ]),
            "tools": ("实用工具", [
                ("🧹  清理临时文件", self.do_clean_temp),
                ("🌐  刷新 DNS 缓存", self.do_clear_dns),
                ("🔗  绑定本机 UID", self.show_bind_window),
                ("📋  查看 / 复制 UID", self.show_uid),
            ]),
        }
        title_text, buttons = titles.get(name, ("", []))

        title = QLabel(title_text)
        title.setFont(QFont("Microsoft YaHei UI", 18, QFont.Bold))
        title.setStyleSheet("color: " + self._t("text") + ";")
        layout.addWidget(title)
        layout.addSpacing(8)

        card = QFrame()
        card.setStyleSheet("QFrame { background-color: " + self._t("card_bg") + "; border-radius: 16px; border: 1px solid " + self._t("border") + "; }")
        cl = QVBoxLayout(card)
        cl.setSpacing(10)
        cl.setContentsMargins(24, 20, 24, 20)

        for text, callback in buttons:
            btn = QPushButton(text)
            btn.setFont(QFont("Microsoft YaHei UI", 12))
            btn.setCursor(Qt.PointingHandCursor)
            btn.setStyleSheet(self._btn_style())
            btn.clicked.connect(callback)
            cl.addWidget(btn)

        layout.addWidget(card)
        layout.addStretch()
        return page

    def _btn_style(self, secondary=False):
        if secondary:
            return (
                "QPushButton { background: transparent; color: " + self._t("text") +
                "; border: 1px solid " + self._t("border") + "; border-radius: 8px; padding: 10px; }"
                "QPushButton:hover { border-color: " + self._t("accent") + "; color: " + self._t("accent") + "; }"
            )
        return (
            "QPushButton { background-color: " + self._t("btn_bg") + "; color: white; border: none;"
            " border-radius: 8px; padding: 10px; }"
            "QPushButton:hover { background-color: " + self._t("accent_hover") + "; }"
        )

    # ===== 头像 =====
    def _load_avatar(self):
        """加载头像：本地文件 > 首字母。"""
        if os.path.exists(AVATAR_FILE):
            pixmap = QPixmap(AVATAR_FILE)
            if not pixmap.isNull():
                self.avatar_widget.setAvatarPixmap(pixmap)
                return
        # 显示首字母
        ch = (self.username or "?").upper()[:1] if self.username else "?"
        self.avatar_widget.setAvatarText(ch, self._t("accent"), "white")
        self.avatar_label.setText("")

    def on_avatar_click(self, *args):
        """点击头像弹出菜单：个人中心 / 设置 / 退出。"""
        menu = QMenu(self)
        menu.setStyleSheet("""
            QMenu { background-color: """ + self._t("bg") + """; border: 1px solid """ + self._t("border") + """; border-radius: 8px; padding: 6px; }
            QMenu::item { padding: 8px 24px; border-radius: 6px; color: """ + self._t("text") + """; }
            QMenu::item:selected { background-color: """ + self._t("accent") + """; color: white; }
        """)

        profile_action = menu.addAction("👤  个人中心")
        menu.addSeparator()
        if self.theme == "dark":
            theme_action = menu.addAction("☀️  切换白天模式")
        else:
            theme_action = menu.addAction("🌙  切换深夜模式")
        menu.addSeparator()
        logout_action = menu.addAction("🚪  退出登录")

        action = menu.exec_(self.avatar_widget.mapToGlobal(self.avatar_widget.rect().bottomLeft()))

        if action == profile_action:
            self._show_profile_dialog()
        elif action == theme_action:
            self._toggle_theme()
        elif action == logout_action:
            self.close()

    def _show_profile_dialog(self):
        """个人中心弹窗。"""
        from PyQt5.QtWidgets import QDialog
        dlg = QDialog(self)
        dlg.setWindowTitle("个人中心")
        dlg.setFixedSize(440, 560)
        dlg.setStyleSheet("background-color: " + self._t("bg") + ";")
        dl = QVBoxLayout(dlg)
        dl.setContentsMargins(28, 24, 28, 24)
        dl.setSpacing(12)

        title = QLabel("个人中心")
        title.setFont(QFont("Microsoft YaHei UI", 16, QFont.Bold))
        title.setStyleSheet("color: " + self._t("text") + ";")
        dl.addWidget(title)

        # 头像
        avatar_row = QHBoxLayout()
        av = QLabel()
        av.setFixedSize(64, 64)
        av.setAlignment(Qt.AlignCenter)
        if os.path.exists(AVATAR_FILE):
            pm = QPixmap(AVATAR_FILE)
            if not pm.isNull():
                mask = QBitmap(64, 64)
                mask.fill(Qt.color0)
                p = QPainter(mask)
                p.setRenderHint(QPainter.Antialiasing)
                p.setBrush(Qt.color1)
                p.drawEllipse(0, 0, 64, 64)
                p.end()
                pm = pm.scaled(64, 64, Qt.KeepAspectRatioByExpanding, Qt.SmoothTransformation)
                pm.setMask(mask)
                av.setPixmap(pm)
        else:
            ch = (self.username or "?")[:1].upper()
            av.setText(ch)
            av.setFont(QFont("Microsoft YaHei UI", 24, QFont.Bold))
            av.setStyleSheet("background-color: " + self._t("accent") + "; color: white; border-radius: 32px;")
        avatar_row.addWidget(av)

        btns = QVBoxLayout()
        sel_btn = QPushButton("选择头像")
        sel_btn.setCursor(Qt.PointingHandCursor)
        sel_btn.setStyleSheet(self._btn_style(secondary=True))
        sel_btn.clicked.connect(lambda: self._select_avatar(dlg))
        btns.addWidget(sel_btn)

        sync_btn = QPushButton("同步到服务器")
        sync_btn.setCursor(Qt.PointingHandCursor)
        sync_btn.setStyleSheet(self._btn_style())
        sync_btn.clicked.connect(lambda: self._sync_avatar(dlg))
        btns.addWidget(sync_btn)
        avatar_row.addLayout(btns)
        avatar_row.addStretch()
        dl.addLayout(avatar_row)

        # 资料字段
        self._profile_inputs = {}
        for key, label in [("nickname", "昵称"), ("qq", "QQ"), ("phone", "手机")]:
            row = QHBoxLayout()
            lbl = QLabel(label)
            lbl.setFont(QFont("Microsoft YaHei UI", 10))
            lbl.setStyleSheet("color: " + self._t("subtext") + ";")
            lbl.setFixedWidth(50)
            row.addWidget(lbl)
            edit = QLineEdit()
            edit.setStyleSheet(
                "QLineEdit { background-color: " + self._t("bg") + "; border: 1px solid " + self._t("border") +
                "; border-radius: 6px; padding: 6px 10px; color: " + self._t("text") + "; }"
            )
            self._profile_inputs[key] = edit
            row.addWidget(edit)
            dl.addLayout(row)

        # 留言
        lbl = QLabel("个性留言")
        lbl.setFont(QFont("Microsoft YaHei UI", 10))
        lbl.setStyleSheet("color: " + self._t("subtext") + ";")
        dl.addWidget(lbl)
        msg_edit = QTextEdit()
        msg_edit.setFixedHeight(60)
        msg_edit.setStyleSheet(
            "QTextEdit { background-color: " + self._t("bg") + "; border: 1px solid " + self._t("border") +
            "; border-radius: 6px; padding: 6px 10px; color: " + self._t("text") + "; }"
        )
        self._profile_inputs["message"] = msg_edit
        dl.addWidget(msg_edit)

        # 巴法云
        lbl = QLabel("巴法云 Topic")
        lbl.setFont(QFont("Microsoft YaHei UI", 10))
        lbl.setStyleSheet("color: " + self._t("subtext") + ";")
        dl.addWidget(lbl)
        bemfa_edit = QLineEdit()
        bemfa_edit.setStyleSheet(
            "QLineEdit { background-color: " + self._t("bg") + "; border: 1px solid " + self._t("border") +
            "; border-radius: 6px; padding: 6px 10px; color: " + self._t("text") + "; }"
        )
        self._profile_inputs["bemfa_topic"] = bemfa_edit
        dl.addWidget(bemfa_edit)

        # 填充已有数据
        if self.profile_data:
            self._profile_inputs["nickname"].setText(self.profile_data.get("nickname") or "")
            self._profile_inputs["qq"].setText(self.profile_data.get("qq") or "")
            self._profile_inputs["phone"].setText(self.profile_data.get("phone") or "")
            self._profile_inputs["message"].setPlainText(self.profile_data.get("message") or "")
            self._profile_inputs["bemfa_topic"].setText(self.profile_data.get("bemfa_topic") or "")

        # 保存按钮
        save_btn = QPushButton("💾 保存到服务器")
        save_btn.setFont(QFont("Microsoft YaHei UI", 11, QFont.Bold))
        save_btn.setCursor(Qt.PointingHandCursor)
        save_btn.setStyleSheet(self._btn_style())
        save_btn.clicked.connect(lambda: self._save_profile(dlg))
        dl.addWidget(save_btn)

        dlg.exec_()

    def _select_avatar(self, parent_dlg):
        path, _ = QFileDialog.getOpenFileName(parent_dlg, "选择头像", "", "图片 (*.png *.jpg *.jpeg)")
        if path:
            shutil.copy2(path, AVATAR_FILE)
            self._load_avatar()

    def _sync_avatar(self, parent_dlg):
        if not self.ws_client or not self.ws_client.is_connected:
            QMessageBox.warning(parent_dlg, "提示", "未连接服务器")
            return
        self.ws_client.send({"action": "update_avatar", "avatar": "file://" + AVATAR_FILE.replace("\\", "/")})
        QMessageBox.information(parent_dlg, "同步", "头像已同步到服务器")

    def _save_profile(self, dlg):
        if not self.ws_client or not self.ws_client.is_connected:
            QMessageBox.warning(dlg, "提示", "未连接服务器")
            return
        data = {k: (v.text().strip() if hasattr(v, "text") else v.toPlainText().strip())
                for k, v in self._profile_inputs.items()}
        self.ws_client.send({"action": "update_profile", "nickname": data["nickname"],
                            "qq": data["qq"], "phone": data["phone"], "message": data["message"]})
        if data["bemfa_topic"]:
            self.ws_client.send({"action": "set_bemfa_topic", "topic": data["bemfa_topic"]})
        self.profile_data = data
        try:
            with open(PROFILE_CACHE, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
        except Exception:
            pass
        QMessageBox.information(dlg, "保存", "资料已保存到服务器")

    def paintEvent(self, event):
        """绘制缓存背景图（比 QPalette 高效，拖动不闪）。"""
        from PyQt5.QtGui import QPainter
        if hasattr(self, '_bg_pixmap') and self._bg_pixmap:
            painter = QPainter(self)
            painter.drawPixmap(0, 0, self._bg_pixmap)

    def _toggle_theme(self):
        self.theme = "light" if self.theme == "dark" else "dark"
        self.config.set("ui", "theme", self.theme)
        with open(CONFIG_FILE, "w") as f:
            self.config.write(f)
        # 关闭旧 WebSocket
        if self.ws_client:
            self.ws_client.stop()
            self.ws_client = None
        # 移除旧 central widget（避免重复堆叠）
        self.takeCentralWidget()
        # 重建 UI
        self.init_ui()
        self.init_websocket()
        QTimer.singleShot(500, self.load_profile_from_server)

    # ===== 导航 =====
    def on_nav_changed(self, current, previous):
        if not current:
            return
        name = current.data(Qt.UserRole)
        index_map = {"home": 0, "schedule": 1, "system": 2, "network": 3, "tools": 4}
        self.content.setCurrentIndex(index_map.get(name, 0))

    # ===== WebSocket =====
    def init_websocket(self):
        self.ws_client = PRTSWebSocketClient(
            server_url=self.config.get("server", "url", fallback="ws://8.153.36.132:8765"),
            client_id=self.config.get("client", "id")
        )
        self.ws_client.connected.connect(self.on_ws_connected)
        self.ws_client.disconnected.connect(self.on_ws_disconnected)
        self.ws_client.shutdown_triggered.connect(self.handle_shutdown)
        self._orig_on_message = self.ws_client._on_message
        self.ws_client._on_message = self._ws_message_wrapper
        self.ws_client.start()

    def _ws_message_wrapper(self, ws, message):
        try:
            data = json.loads(message)
            if data.get("type") == "pong":
                return
            if data.get("success") and data.get("profile"):
                self.profile_data = data["profile"]
        except Exception:
            pass
        self._orig_on_message(ws, message)

    def on_ws_connected(self):
        if hasattr(self, "home_status"):
            self.home_status.setText("> CONNECTED")
            self.home_status.setStyleSheet("color: #3fb950;")
        QTimer.singleShot(500, self.load_profile_from_server)

    def on_ws_disconnected(self):
        if hasattr(self, "home_status"):
            self.home_status.setText("> DISCONNECTED")
            self.home_status.setStyleSheet("color: #f85149;")

    def load_profile_from_server(self):
        if self.ws_client and self.ws_client.is_connected:
            self.ws_client.send({"action": "get_profile"})

    def handle_shutdown(self, delay, message):
        if delay == 0:
            reply = QMessageBox.question(self, "远程关机", "收到立即关机指令，是否执行？",
                                         QMessageBox.Yes | QMessageBox.No)
            if reply == QMessageBox.Yes:
                shutdown_now()
        else:
            CountdownDialog(delay, message, self).exec_()

    def do_clean_temp(self):
        QMessageBox.information(self, "清理结果", clean_temp_files())

    def do_clear_dns(self):
        QMessageBox.information(self, "DNS 缓存", clear_dns_cache())

    def do_schedule(self):
        try:
            mins = int(self.sched_input.text())
            schedule_shutdown(mins)
            QMessageBox.information(self, "定时关机", "系统将在 {} 分钟后关机".format(mins))
        except ValueError:
            QMessageBox.warning(self, "错误", "请输入有效的分钟数")

    def do_cancel_shutdown(self):
        cancel_shutdown()
        QMessageBox.information(self, "取消", "已取消定时关机")

    def do_shutdown_now(self):
        reply = QMessageBox.question(self, "确认", "确定要立即关机吗？", QMessageBox.Yes | QMessageBox.No)
        if reply == QMessageBox.Yes:
            shutdown_now()

    def show_uid(self):
        uid = self.config.get("client", "id")
        QApplication.clipboard().setText(uid)
        msg = QMessageBox(self)
        msg.setWindowTitle("UID")
        msg.setText("本机 UID 已复制到剪贴板:\n\n" + uid)
        msg.exec_()

    def show_bind_window(self):
        if not self.username:
            return QMessageBox.warning(self, "提示", "请先登录")
        reply = QMessageBox.question(self, "绑定", "确认将本机 UID 与账号 {} 绑定？".format(self.username),
                                     QMessageBox.Yes | QMessageBox.No)
        if reply == QMessageBox.Yes and self.ws_client and self.ws_client.is_connected:
            self.ws_client.send({"action": "bind_client", "username": self.username,
                                "client_id": self.config.get("client", "id")})
            QMessageBox.information(self, "提示", "绑定请求已发送")

    def closeEvent(self, event):
        if self.ws_client:
            self.ws_client.stop()
        event.accept()
