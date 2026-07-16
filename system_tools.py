# -*- coding: utf-8 -*-
"""PRTS 系统工具函数 + 远程关机倒计时对话框（基于 PyQt5）"""
import os
import subprocess
import tempfile
import shutil
import platform
import socket
from PyQt5.QtWidgets import (
    QDialog, QVBoxLayout, QLabel, QPushButton, QMessageBox,
    QHBoxLayout, QGridLayout, QFrame
)
from PyQt5.QtCore import Qt, QTimer
from PyQt5.QtGui import QFont

try:
    import psutil
    HAS_PSUTIL = True
except ImportError:
    HAS_PSUTIL = False


# ---------- 系统信息 ----------
def get_system_info():
    """获取系统信息：CPU、内存、磁盘使用率"""
    info = {}
    # 基础系统信息
    info['os'] = platform.system() + ' ' + platform.release()
    info['hostname'] = socket.gethostname()
    info['arch'] = platform.machine()

    if HAS_PSUTIL:
        # CPU
        info['cpu_percent'] = psutil.cpu_percent(interval=1)
        info['cpu_count'] = psutil.cpu_count(logical=True)
        info['cpu_freq'] = psutil.cpu_freq().current if psutil.cpu_freq() else 0

        # 内存
        mem = psutil.virtual_memory()
        info['mem_total'] = round(mem.total / (1024**3), 1)
        info['mem_used'] = round(mem.used / (1024**3), 1)
        info['mem_percent'] = mem.percent

        # 磁盘
        disk = psutil.disk_usage('C:\\' if os.name == 'nt' else '/')
        info['disk_total'] = round(disk.total / (1024**3), 1)
        info['disk_used'] = round(disk.used / (1024**3), 1)
        info['disk_percent'] = disk.percent

        # 开机时间
        import datetime
        boot_time = datetime.datetime.fromtimestamp(psutil.boot_time())
        info['boot_time'] = boot_time.strftime('%Y-%m-%d %H:%M:%S')

    return info


def show_system_info_dialog(parent=None):
    """弹出系统信息对话框"""
    info = get_system_info()
    dlg = QDialog(parent)
    dlg.setWindowTitle("系统信息")
    dlg.setFixedSize(480, 600)
    dlg.setStyleSheet("background-color: #fdfdfd;")

    layout = QVBoxLayout(dlg)
    layout.setContentsMargins(30, 30, 30, 30)
    layout.setSpacing(20)

    title = QLabel("📊 系统信息")
    title.setFont(QFont("微软雅黑", 16, QFont.Bold))
    title.setAlignment(Qt.AlignCenter)
    title.setStyleSheet("color: #2c3e50;")
    layout.addWidget(title)

    # 信息卡片
    card = QFrame()
    card.setStyleSheet("QFrame { background-color: #f8f9fa; border-radius: 12px; }")
    card_layout = QGridLayout(card)
    card_layout.setSpacing(18)
    card_layout.setContentsMargins(20, 20, 20, 20)

    rows = [
        ("操作系统", info.get('os', '未知')),
        ("主机名", info.get('hostname', '未知')),
        ("CPU 使用率", "{}% ({} 核)".format(info.get('cpu_percent', 0), info.get('cpu_count', 0))),
        ("内存使用", "{}/{} GB ({}%)".format(
            info.get('mem_used', 0), info.get('mem_total', 0), info.get('mem_percent', 0))),
        ("磁盘使用", "{}/{} GB ({}%)".format(
            info.get('disk_used', 0), info.get('disk_total', 0), info.get('disk_percent', 0))),
        ("开机时间", info.get('boot_time', '未知')),
    ]

    for i, (label, value) in enumerate(rows):
        lbl = QLabel(label)
        lbl.setFont(QFont("微软雅黑", 10))
        lbl.setStyleSheet("color: #7f8c8d;")
        card_layout.addWidget(lbl, i, 0)

        val = QLabel(str(value))
        val.setFont(QFont("微软雅黑", 10, QFont.Medium))
        val.setStyleSheet("color: #2c3e50;")
        card_layout.addWidget(val, i, 1)

    layout.addWidget(card)

    # 进度条样式
    if HAS_PSUTIL:
        for label_text, percent, color in [
            ("CPU", info.get('cpu_percent', 0), "#3498db"),
            ("内存", info.get('mem_percent', 0), "#2ecc71"),
            ("磁盘", info.get('disk_percent', 0), "#e74c3c"),
        ]:
            bar_label = QLabel("{}: {}%".format(label_text, int(percent)))
            bar_label.setFont(QFont("微软雅黑", 9))
            layout.addWidget(bar_label)

            bar = QFrame()
            bar.setFixedHeight(12)
            bar.setStyleSheet("""
                QFrame {{ background-color: #ecf0f1; border-radius: 6px; }}
            """)
            fill = QFrame(bar)
            fill.setGeometry(0, 0, int(380 * percent / 100), 12)
            fill.setStyleSheet("""
                QFrame {{ background-color: {}; border-radius: 6px; }}
            """.format(color))
            layout.addWidget(bar)

    close_btn = QPushButton("关闭")
    close_btn.setFont(QFont("微软雅黑", 11))
    close_btn.setStyleSheet("""
        QPushButton {
            background-color: #3498db; color: white;
            border-radius: 10px; padding: 10px;
        }
        QPushButton:hover { background-color: #2980b9; }
    """)
    close_btn.clicked.connect(dlg.accept)
    layout.addWidget(close_btn)

    dlg.exec_()


# ---------- 电源管理 ----------
def restart_now():
    """立即重启"""
    os.system("shutdown /r /t 0")


def hibernate():
    """休眠"""
    os.system("shutdown /h")


def lock_screen():
    """锁屏"""
    os.system("rundll32.exe user32.dll,LockWorkStation")


# ---------- 网络诊断 ----------
def get_network_info():
    """获取网络信息：本机IP、网关等"""
    info = {}
    try:
        hostname = socket.gethostname()
        info['hostname'] = hostname
        info['local_ip'] = socket.gethostbyname(hostname)
    except Exception:
        info['local_ip'] = '获取失败'

    if HAS_PSUTIL:
        try:
            # 获取所有网络接口
            addrs = psutil.net_if_addrs()
            interfaces = []
            for name, addr_list in addrs.items():
                for addr in addr_list:
                    if addr.family == socket.AF_INET:
                        interfaces.append("{}: {}".format(name, addr.address))
            info['interfaces'] = interfaces
        except Exception:
            info['interfaces'] = []

        try:
            info['net_sent'] = round(psutil.net_io_counters().bytes_sent / (1024**2), 1)
            info['net_recv'] = round(psutil.net_io_counters().bytes_recv / (1024**2), 1)
        except Exception:
            pass

    return info


def ping_host(host="8.8.8.8", count=4):
    """Ping 测试"""
    try:
        result = subprocess.run(
            "ping -n {} {}".format(count, host),
            shell=True, capture_output=True, text=True, timeout=30
        )
        if result.returncode == 0:
            return result.stdout.strip()
        else:
            return "Ping 失败:\n{}".format(result.stdout.strip())
    except Exception as e:
        return "Ping 出错: {}".format(e)


def show_network_dialog(parent=None):
    """弹出网络诊断对话框"""
    info = get_network_info()
    dlg = QDialog(parent)
    dlg.setWindowTitle("网络诊断")
    dlg.setFixedSize(420, 400)
    dlg.setStyleSheet("background-color: #fdfdfd;")

    layout = QVBoxLayout(dlg)
    layout.setContentsMargins(25, 25, 25, 25)
    layout.setSpacing(12)

    title = QLabel("🌐 网络诊断")
    title.setFont(QFont("微软雅黑", 16, QFont.Bold))
    title.setAlignment(Qt.AlignCenter)
    title.setStyleSheet("color: #2c3e50;")
    layout.addWidget(title)

    # 网络信息
    card = QFrame()
    card.setStyleSheet("QFrame { background-color: #f8f9fa; border-radius: 12px; padding: 15px; }")
    card_layout = QVBoxLayout(card)
    card_layout.setSpacing(8)

    for label, value in [
        ("主机名", info.get('hostname', '未知')),
        ("本机 IP", info.get('local_ip', '未知')),
        ("已发送", "{} MB".format(info.get('net_sent', 0))),
        ("已接收", "{} MB".format(info.get('net_recv', 0))),
    ]:
        row = QHBoxLayout()
        lbl = QLabel(label)
        lbl.setFont(QFont("微软雅黑", 10))
        lbl.setStyleSheet("color: #7f8c8d; min-width: 80px;")
        row.addWidget(lbl)
        val = QLabel(str(value))
        val.setFont(QFont("微软雅黑", 10))
        val.setStyleSheet("color: #2c3e50;")
        row.addWidget(val)
        card_layout.addLayout(row)

    # 网络接口
    if info.get('interfaces'):
        iface_label = QLabel("网络接口:")
        iface_label.setFont(QFont("微软雅黑", 10))
        iface_label.setStyleSheet("color: #7f8c8d;")
        card_layout.addWidget(iface_label)
        for iface in info['interfaces'][:5]:
            iface_val = QLabel("  " + iface)
            iface_val.setFont(QFont("微软雅黑", 9))
            iface_val.setStyleSheet("color: #2c3e50;")
            iface_val.setWordWrap(True)
            card_layout.addWidget(iface_val)

    layout.addWidget(card)

    # 按钮
    btn_layout = QHBoxLayout()

    ping_btn = QPushButton("Ping 测试")
    ping_btn.setFont(QFont("微软雅黑", 10))
    ping_btn.setStyleSheet("""
        QPushButton { background-color: #3498db; color: white; border-radius: 10px; padding: 8px; }
        QPushButton:hover { background-color: #2980b9; }
    """)
    ping_btn.clicked.connect(lambda: QMessageBox.information(dlg, "Ping 结果", ping_host()))
    btn_layout.addWidget(ping_btn)

    dns_btn = QPushButton("刷新 DNS")
    dns_btn.setFont(QFont("微软雅黑", 10))
    dns_btn.setStyleSheet("""
        QPushButton { background-color: #2ecc71; color: white; border-radius: 10px; padding: 8px; }
        QPushButton:hover { background-color: #27ae60; }
    """)
    dns_btn.clicked.connect(lambda: QMessageBox.information(dlg, "DNS 缓存", clear_dns_cache()))
    btn_layout.addWidget(dns_btn)

    close_btn = QPushButton("关闭")
    close_btn.setFont(QFont("微软雅黑", 10))
    close_btn.setStyleSheet("""
        QPushButton { background-color: #95a5a6; color: white; border-radius: 10px; padding: 8px; }
        QPushButton:hover { background-color: #7f8c8d; }
    """)
    close_btn.clicked.connect(dlg.accept)
    btn_layout.addWidget(close_btn)

    layout.addLayout(btn_layout)
    dlg.exec_()


# ---------- 原有工具函数 ----------
def clean_temp_files():
    """清理 Windows 临时文件"""
    try:
        temp_dir = tempfile.gettempdir()
        count = 0
        for item in os.listdir(temp_dir):
            item_path = os.path.join(temp_dir, item)
            try:
                if os.path.isfile(item_path):
                    os.remove(item_path)
                    count += 1
                elif os.path.isdir(item_path):
                    shutil.rmtree(item_path, ignore_errors=True)
                    count += 1
            except Exception:
                pass
        return "清理完成，共删除 {} 个临时文件/文件夹".format(count)
    except Exception as e:
        return "清理失败: {}".format(e)


def clear_dns_cache():
    """刷新 DNS 缓存（兼容中英文系统）"""
    try:
        result = subprocess.run(
            "ipconfig /flushdns", shell=True, capture_output=True, text=True
        )
        if result.returncode == 0:
            return "DNS 缓存刷新成功\n{}".format(result.stdout.strip())
        else:
            return "刷新失败，错误码 {}:\n{}".format(result.returncode, result.stderr.strip())
    except Exception as e:
        return "执行失败: {}".format(e)


def shutdown_now():
    """立即关机"""
    os.system("shutdown /s /t 0")


def schedule_shutdown(minutes):
    """定时关机（分钟）"""
    seconds = minutes * 60
    os.system("shutdown /s /t {}".format(seconds))


def cancel_shutdown():
    """取消定时关机"""
    os.system("shutdown /a")


# ---------- 电源管理对话框 ----------
def show_power_dialog(parent=None):
    """弹出电源管理对话框"""
    dlg = QDialog(parent)
    dlg.setWindowTitle("电源管理")
    dlg.setFixedSize(340, 380)
    dlg.setStyleSheet("background-color: #fdfdfd;")

    layout = QVBoxLayout(dlg)
    layout.setContentsMargins(25, 25, 25, 25)
    layout.setSpacing(15)
    layout.setAlignment(Qt.AlignCenter)

    title = QLabel("⚡ 电源管理")
    title.setFont(QFont("微软雅黑", 16, QFont.Bold))
    title.setAlignment(Qt.AlignCenter)
    title.setStyleSheet("color: #2c3e50;")
    layout.addWidget(title)

    def make_btn(text, color, callback, confirm_msg=None):
        btn = QPushButton(text)
        btn.setFont(QFont("微软雅黑", 12, QFont.Medium))
        btn.setStyleSheet("""
            QPushButton {{
                background-color: {}; color: white;
                border-radius: 14px; padding: 14px;
            }}
            QPushButton:hover {{ background-color: {}; }}
        """.format(color, _darken_color(color)))
        def on_click():
            if confirm_msg:
                reply = QMessageBox.question(dlg, "确认", confirm_msg,
                                             QMessageBox.Yes | QMessageBox.No)
                if reply != QMessageBox.Yes:
                    return
            callback()
            dlg.accept()
        btn.clicked.connect(on_click)
        return btn

    layout.addWidget(make_btn("🔄 重启计算机", "#3498db", restart_now, "确定要重启计算机吗？"))
    layout.addWidget(make_btn("💤 休眠", "#9b59b6", hibernate, "确定要让计算机休眠吗？"))
    layout.addWidget(make_btn("🔒 锁定屏幕", "#f39c12", lock_screen))
    layout.addWidget(make_btn("⚠️ 关机", "#e74c3c", shutdown_now, "确定要立即关机吗？"))

    cancel_btn = QPushButton("取消")
    cancel_btn.setFont(QFont("微软雅黑", 11))
    cancel_btn.setStyleSheet("""
        QPushButton { background-color: #bdc3c7; color: white; border-radius: 14px; padding: 12px; }
        QPushButton:hover { background-color: #95a5a6; }
    """)
    cancel_btn.clicked.connect(dlg.reject)
    layout.addWidget(cancel_btn)

    dlg.exec_()


def _darken_color(hex_color, factor=0.85):
    """加深颜色"""
    try:
        h = hex_color.lstrip('#')
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        r, g, b = int(r * factor), int(g * factor), int(b * factor)
        return "#{:02x}{:02x}{:02x}".format(r, g, b)
    except Exception:
        return hex_color


# ---------- 远程关机倒计时对话框 ----------
class CountdownDialog(QDialog):
    """远程关机倒计时对话框。"""

    def __init__(self, seconds, message="", parent=None):
        super().__init__(parent)
        self.remaining = int(seconds)
        self.setWindowTitle("远程关机")
        self.setFixedSize(360, 220)
        self.setWindowFlags(self.windowFlags() | Qt.WindowStaysOnTopHint)
        self.setStyleSheet("background-color: #fdfdfd;")

        layout = QVBoxLayout(self)
        layout.setAlignment(Qt.AlignCenter)
        layout.setSpacing(12)
        layout.setContentsMargins(25, 25, 25, 25)

        if message:
            msg_label = QLabel(message)
            msg_label.setFont(QFont("微软雅黑", 10))
            msg_label.setAlignment(Qt.AlignCenter)
            msg_label.setWordWrap(True)
            msg_label.setStyleSheet("color: #2c3e50;")
            layout.addWidget(msg_label)

        self.time_label = QLabel("系统将在 {} 秒后关机...".format(self.remaining))
        self.time_label.setFont(QFont("微软雅黑", 14, QFont.Bold))
        self.time_label.setAlignment(Qt.AlignCenter)
        self.time_label.setStyleSheet("color: #e74c3c;")
        layout.addWidget(self.time_label)

        cancel_btn = QPushButton("取消关机")
        cancel_btn.setFont(QFont("微软雅黑", 11, QFont.Bold))
        cancel_btn.setStyleSheet("""
            QPushButton {
                background-color: #f39c12; color: white;
                border-radius: 12px; padding: 10px 30px;
            }
            QPushButton:hover { background-color: #e67e22; }
            QPushButton:pressed { background-color: #d35400; }
        """)
        cancel_btn.clicked.connect(self._cancel)
        layout.addWidget(cancel_btn, alignment=Qt.AlignCenter)

        self._timer = QTimer(self)
        self._timer.timeout.connect(self._tick)
        self._timer.start(1000)

    def _tick(self):
        self.remaining -= 1
        if self.remaining <= 0:
            self._timer.stop()
            self.accept()
            shutdown_now()
        else:
            self.time_label.setText("系统将在 {} 秒后关机...".format(self.remaining))

    def _cancel(self):
        self._timer.stop()
        cancel_shutdown()
        self.reject()
