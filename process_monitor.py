# -*- coding: utf-8 -*-
"""
PRTS v2.2 后台占用检查 - 柱状图展示进程 CPU/内存占用。

功能：
  1. 获取 Top 15 进程的 CPU 和内存占用
  2. 水平柱状图可视化展示
  3. 实时刷新（2 秒一次）
  4. 深色科技风 UI（与 NetPulse 风格统一）
  5. 需要管理员权限才能获取完整进程信息
"""
import psutil

from PyQt5.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QFrame, QSplitter, QWidget, QScrollArea
)
from PyQt5.QtCore import Qt, QTimer
from PyQt5.QtGui import QFont, QPainter, QPen, QColor, QBrush, QLinearGradient

DARK_BG = "#0b1120"
CARD_BG = "#1a2332"
INPUT_BG = "#0f172a"
BORDER = "#2d3a4f"
ACCENT = "#3b82f6"
TEXT_MAIN = "#e8edf5"
TEXT_SUB = "#8aa1c9"
GREEN = "#4ade80"
YELLOW = "#facc15"
RED = "#f87171"
PURPLE = "#a78bfa"


class ProcessBarChart(QWidget):
    """进程占用柱状图画布。"""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.processes = []  # [(name, cpu%, mem%)]
        self.mode = "cpu"    # "cpu" 或 "mem"
        self.setMinimumHeight(500)
        self.setStyleSheet("background-color: {}; border-radius: 12px;".format(DARK_BG))

    def set_data(self, processes, mode="cpu"):
        self.processes = processes
        self.mode = mode
        self.update()

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        w = self.width()
        h = self.height()
        painter.fillRect(0, 0, w, h, QColor(DARK_BG))

        if not self.processes:
            painter.setPen(QColor("#4a6a8a"))
            painter.setFont(QFont("Segoe UI", 13))
            painter.drawText(self.rect(), Qt.AlignCenter, "正在采集进程数据...")
            return

        n = len(self.processes)
        bar_h = min(36, (h - 20) // max(n, 1))
        gap = 6
        left_pad = 160  # 进程名区域
        right_pad = 70  # 百分比区域
        bar_area_w = w - left_pad - right_pad - 20

        for i, (name, cpu, mem) in enumerate(self.processes):
            y = 10 + i * (bar_h + gap)
            value = cpu if self.mode == "cpu" else mem
            bar_w = max(int(bar_area_w * value / 100), 2)

            # 进程名
            painter.setPen(QColor(TEXT_MAIN))
            painter.setFont(QFont("Segoe UI", 10))
            short_name = name[:20] + "..." if len(name) > 20 else name
            painter.drawText(10, y + bar_h // 2 + 4, short_name)

            # 柱状条背景
            painter.setBrush(QBrush(QColor("#101b2b")))
            painter.setPen(Qt.NoPen)
            painter.drawRoundedRect(left_pad, y + 4, bar_area_w, bar_h - 8, 6, 6)

            # 柱状条填充（渐变色）
            if value < 30:
                color = QColor(GREEN)
            elif value < 60:
                color = QColor(YELLOW)
            else:
                color = QColor(RED)

            gradient = QLinearGradient(left_pad, 0, left_pad + bar_w, 0)
            light = QColor(color)
            light.setAlpha(180)
            gradient.setColorAt(0, light)
            gradient.setColorAt(1, color)
            painter.setBrush(QBrush(gradient))
            painter.drawRoundedRect(left_pad, y + 4, bar_w, bar_h - 8, 6, 6)

            # 百分比文字
            painter.setPen(QColor(TEXT_MAIN))
            painter.setFont(QFont("Consolas", 11, QFont.Bold))
            painter.drawText(left_pad + bar_area_w + 10, y + bar_h // 2 + 4,
                           "{:.1f}%".format(value))


class ProcessMonitorDialog(QDialog):
    """后台占用检查对话框。"""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle("后台占用检查")
        self.setFixedSize(760, 700)
        self.setStyleSheet("background-color: {}; color: {};".format(DARK_BG, TEXT_MAIN))

        self.timer = QTimer(self)
        self.timer.timeout.connect(self.refresh)
        self._build_ui()

    def _build_ui(self):
        layout = QVBoxLayout(self)
        layout.setContentsMargins(24, 24, 24, 24)
        layout.setSpacing(16)

        # 标题
        title = QLabel("📊 后台占用检查")
        title.setFont(QFont("Segoe UI", 18, QFont.DemiBold))
        title.setStyleSheet("color: {};".format(TEXT_MAIN))
        layout.addWidget(title)

        sub = QLabel("实时监控进程 CPU 与内存占用，柱状图可视化展示")
        sub.setFont(QFont("Segoe UI", 11))
        sub.setStyleSheet("color: {}; border-left: 3px solid {}; padding-left: 10px;".format(TEXT_SUB, ACCENT))
        layout.addWidget(sub)

        # 总览统计
        overview = QFrame()
        overview.setStyleSheet("background-color: {}; border-radius: 16px; border: 1px solid {};".format("#101b2b", BORDER))
        ov_layout = QHBoxLayout(overview)
        ov_layout.setContentsMargins(20, 12, 20, 12)

        self.overview_labels = {}
        for key, label_text in [("total_cpu", "CPU 总占用"), ("total_mem", "内存总占用"),
                                 ("proc_count", "进程数"), ("mem_used", "内存已用")]:
            frame = QFrame()
            fl = QVBoxLayout(frame)
            fl.setAlignment(Qt.AlignCenter)
            fl.setSpacing(2)
            lbl = QLabel(label_text)
            lbl.setFont(QFont("Segoe UI", 8))
            lbl.setStyleSheet("color: #7a93b8;")
            lbl.setAlignment(Qt.AlignCenter)
            fl.addWidget(lbl)
            val = QLabel("--")
            val.setFont(QFont("Segoe UI", 14, QFont.Bold))
            val.setStyleSheet("color: {};".format(TEXT_MAIN))
            val.setAlignment(Qt.AlignCenter)
            fl.addWidget(val)
            self.overview_labels[key] = val
            ov_layout.addWidget(frame)

        layout.addWidget(overview)

        # 切换按钮
        btn_row = QHBoxLayout()
        self.cpu_btn = QPushButton("CPU 占用")
        self.cpu_btn.setCursor(Qt.PointingHandCursor)
        self.cpu_btn.setStyleSheet(self._btn_style(ACCENT, active=True))
        self.cpu_btn.clicked.connect(lambda: self.switch_mode("cpu"))
        btn_row.addWidget(self.cpu_btn)

        self.mem_btn = QPushButton("内存占用")
        self.mem_btn.setCursor(Qt.PointingHandCursor)
        self.mem_btn.setStyleSheet(self._btn_style("#1f3145"))
        self.mem_btn.clicked.connect(lambda: self.switch_mode("mem"))
        btn_row.addWidget(self.mem_btn)

        btn_row.addStretch()
        self.refresh_btn = QPushButton("🔄 立即刷新")
        self.refresh_btn.setCursor(Qt.PointingHandCursor)
        self.refresh_btn.setStyleSheet(self._btn_style("#22c55e"))
        self.refresh_btn.clicked.connect(self.refresh)
        btn_row.addWidget(self.refresh_btn)

        layout.addLayout(btn_row)

        # 柱状图区域
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setStyleSheet("QScrollArea { border: none; background: transparent; }")
        self.chart = ProcessBarChart()
        scroll.setWidget(self.chart)
        layout.addWidget(scroll, 1)

        # 启动定时刷新
        self.current_mode = "cpu"
        # 预初始化 CPU 采集（第一次调用返回 0，之后才有真实值）
        psutil.cpu_percent(interval=None)
        for p in psutil.process_iter(['cpu_percent']):
            pass
        self.refresh()
        self.timer.start(3000)  # 3 秒刷新，降低卡顿

    def _btn_style(self, color, active=False):
        if active:
            return """
                QPushButton {{
                    background-color: {}; color: white; border: none;
                    border-radius: 20px; padding: 8px 20px; font-weight: 600;
                }}
            """.format(color)
        return """
            QPushButton {{
                background-color: {}; color: {}; border: 1px solid {};
                border-radius: 20px; padding: 8px 20px; font-weight: 500;
            }}
            QPushButton:hover {{ background-color: {}; }}
        """.format("#101b2b", TEXT_SUB, BORDER, "#1f3145")

    def switch_mode(self, mode):
        self.current_mode = mode
        if mode == "cpu":
            self.cpu_btn.setStyleSheet(self._btn_style(ACCENT, active=True))
            self.mem_btn.setStyleSheet(self._btn_style("#1f3145"))
        else:
            self.mem_btn.setStyleSheet(self._btn_style(PURPLE, active=True))
            self.cpu_btn.setStyleSheet(self._btn_style("#1f3145"))
        self.refresh()

    def refresh(self):
        try:
            # 总览：用非阻塞采集（interval=None 不等待，返回上次调用以来的平均值）
            cpu_total = psutil.cpu_percent(interval=None)
            mem = psutil.virtual_memory()
            self.overview_labels["total_cpu"].setText("{:.0f}%".format(cpu_total))
            self.overview_labels["total_cpu"].setStyleSheet(
                "color: {};".format(GREEN if cpu_total < 60 else YELLOW if cpu_total < 85 else RED))
            self.overview_labels["total_mem"].setText("{:.0f}%".format(mem.percent))
            self.overview_labels["total_mem"].setStyleSheet(
                "color: {};".format(GREEN if mem.percent < 60 else YELLOW if mem.percent < 85 else RED))
            self.overview_labels["proc_count"].setText(str(len(psutil.pids())))
            self.overview_labels["mem_used"].setText("{:.1f} GB".format(mem.used / (1024**3)))

            # Top 15 进程（过滤 System Idle Process，它的 CPU 值无意义）
            procs = []
            for p in psutil.process_iter(['name', 'cpu_percent', 'memory_percent']):
                try:
                    info = p.info
                    name = info['name'] or 'Unknown'
                    # 过滤 System Idle Process / Idle（空闲进程 CPU 值是剩余算力，不是真实占用）
                    if name.lower() in ('system idle process', 'idle', 'system'):
                        continue
                    cpu = min(info['cpu_percent'] or 0, 100)  # 限制不超过 100%
                    procs.append((name, cpu, info['memory_percent'] or 0))
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    continue

            # 按当前模式排序
            sort_idx = 1 if self.current_mode == "cpu" else 2
            procs.sort(key=lambda x: x[sort_idx], reverse=True)
            top15 = procs[:15]

            self.chart.set_data(top15, self.current_mode)

        except Exception as e:
            pass

    def closeEvent(self, event):
        self.timer.stop()
        event.accept()
