# -*- coding: utf-8 -*-
"""PRTS 系统工具函数 + 远程关机倒计时对话框（基于 PyQt5）"""
import os
import subprocess
import tempfile
import shutil
from PyQt5.QtWidgets import (
    QDialog, QVBoxLayout, QLabel, QPushButton, QMessageBox
)
from PyQt5.QtCore import Qt, QTimer
from PyQt5.QtGui import QFont


# ---------- 系统工具函数 ----------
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
        return f"清理完成，共删除 {count} 个临时文件/文件夹"
    except Exception as e:
        return f"清理失败: {e}"


def clear_dns_cache():
    """刷新 DNS 缓存（兼容中英文系统）"""
    try:
        result = subprocess.run(
            "ipconfig /flushdns",
            shell=True,
            capture_output=True,
            text=True
        )
        if result.returncode == 0:
            return f"DNS 缓存刷新成功\n{result.stdout.strip()}"
        else:
            return f"刷新失败，错误码 {result.returncode}:\n{result.stderr.strip()}"
    except Exception as e:
        return f"执行失败: {e}"


def shutdown_now():
    """立即关机"""
    os.system("shutdown /s /t 0")


def schedule_shutdown(minutes: int):
    """定时关机（分钟）"""
    seconds = minutes * 60
    os.system(f"shutdown /s /t {seconds}")


def cancel_shutdown():
    """取消定时关机"""
    os.system("shutdown /a")


# ---------- 远程关机倒计时对话框 ----------
class CountdownDialog(QDialog):
    """远程关机倒计时对话框。

    用法（模态）:
        dlg = CountdownDialog(delay, message, self)
        dlg.exec_()
    """

    def __init__(self, seconds: int, message: str = "", parent=None):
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

        self.time_label = QLabel(f"系统将在 {self.remaining} 秒后关机...")
        self.time_label.setFont(QFont("微软雅黑", 14, QFont.Bold))
        self.time_label.setAlignment(Qt.AlignCenter)
        self.time_label.setStyleSheet("color: #e74c3c;")
        layout.addWidget(self.time_label)

        cancel_btn = QPushButton("取消关机")
        cancel_btn.setFont(QFont("微软雅黑", 11, QFont.Bold))
        cancel_btn.setStyleSheet("""
            QPushButton {
                background-color: #f39c12;
                color: white;
                border-radius: 12px;
                padding: 10px 30px;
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
            self.time_label.setText(f"系统将在 {self.remaining} 秒后关机...")

    def _cancel(self):
        self._timer.stop()
        cancel_shutdown()
        self.reject()
