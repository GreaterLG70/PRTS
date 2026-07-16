# -*- coding: utf-8 -*-
"""
PRTS v2.2 网络波动测试工具 - 仿照 NetPulse 深色科技风设计。

功能：
  1. 实时延迟监测（目标 URL，默认 survoid.top）
  2. 延迟曲线图（QPainter 实时绘制）
  3. 统计：当前/平均/最低最高/丢包率/抖动
  4. 网络质量评级
  5. 多节点延迟检测（ping 多个常用服务器）
  6. AI 网络分析（DeepSeek API，仿 NetPulse）
"""
import threading
import time
import math
import urllib.request
import urllib.error
import socket
import json
from collections import deque

from PyQt5.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QLineEdit, QFrame, QGridLayout, QScrollArea, QWidget
)
from PyQt5.QtCore import Qt, QTimer, pyqtSignal, QThread
from PyQt5.QtGui import QFont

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

MAX_POINTS = 120
TIMEOUT_MS = 5000
INTERVAL_MS = 1000

PING_TARGETS = [
    ("牧歌的小窝", "survoid.top"),
    ("百度", "www.baidu.com"),
    ("GitHub", "github.com"),
    ("腾讯云", "cloud.tencent.com"),
    ("阿里云", "www.aliyun.com"),
]


class LatencyChart(QWidget):
    """延迟曲线图画布。"""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.data = deque(maxlen=MAX_POINTS)
        self.setFixedHeight(200)
        self.setStyleSheet("background-color: " + DARK_BG + "; border-radius: 12px;")

    def add_point(self, value):
        self.data.append(value)
        self.update()

    def clear(self):
        self.data.clear()
        self.update()

    def paintEvent(self, event):
        from PyQt5.QtGui import QPainter, QPen, QColor, QBrush, QPainterPath
        from PyQt5.QtGui import QLinearGradient
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        w = self.width()
        h = self.height()
        painter.fillRect(0, 0, w, h, QColor(DARK_BG))

        # 网格线
        painter.setPen(QPen(QColor("#1a2a40"), 0.5))
        for i in range(5):
            y = (i / 4) * h
            painter.drawLine(0, int(y), w, int(y))

        data = list(self.data)
        if not data:
            painter.setPen(QColor("#4a6a8a"))
            painter.setFont(QFont("Segoe UI", 12))
            painter.drawText(self.rect(), Qt.AlignCenter, "等待数据...")
            return

        valid = [v for v in data if v is not None]
        if not valid:
            painter.setPen(QColor(RED))
            painter.drawText(self.rect(), Qt.AlignCenter, "全部丢包")
            return

        max_val = max(max(valid), 50)
        min_val = min(min(valid), 0)
        rng = max(max_val - min_val, 10)
        pad = 12
        step = (w - pad * 2) / max(len(data) - 1, 1)

        # 渐变填充
        path = QPainterPath()
        path.moveTo(pad, h - pad)
        started = False
        for i, val in enumerate(data):
            x = pad + i * step
            if val is None:
                continue
            y = pad + (1 - (val - min_val) / rng) * (h - pad * 2)
            if not started:
                path.moveTo(x, y)
                started = True
            else:
                path.lineTo(x, y)
        if started:
            path.lineTo(pad + (len(data) - 1) * step, h - pad)
            path.closeSubpath()
            gradient = QLinearGradient(0, 0, 0, h)
            gradient.setColorAt(0, QColor(ACCENT + "66"))
            gradient.setColorAt(1, QColor(ACCENT + "00"))
            painter.setBrush(QBrush(gradient))
            painter.setPen(Qt.NoPen)
            painter.drawPath(path)

        # 曲线
        line_path = QPainterPath()
        started = False
        for i, val in enumerate(data):
            x = pad + i * step
            if val is None:
                continue
            y = pad + (1 - (val - min_val) / rng) * (h - pad * 2)
            if not started:
                line_path.moveTo(x, y)
                started = True
            else:
                line_path.lineTo(x, y)
        painter.setPen(QPen(QColor(ACCENT), 2))
        painter.setBrush(Qt.NoBrush)
        painter.drawPath(line_path)

        # 数据点
        for i, val in enumerate(data):
            x = pad + i * step
            if val is None:
                painter.setPen(QPen(QColor("#ef4444"), 2))
                s = 4
                painter.drawLine(int(x - s), int(pad - s), int(x + s), int(pad + s))
                painter.drawLine(int(x + s), int(pad - s), int(x - s), int(pad + s))
            else:
                y = pad + (1 - (val - min_val) / rng) * (h - pad * 2)
                painter.setBrush(QBrush(QColor("#60a5fa")))
                painter.setPen(Qt.NoPen)
                painter.drawEllipse(int(x - 2.5), int(y - 2.5), 5, 5)

        # 最新值标注
        last = data[-1]
        if last is not None:
            last_x = pad + (len(data) - 1) * step
            last_y = pad + (1 - (last - min_val) / rng) * (h - pad * 2)
            painter.setPen(QColor(YELLOW))
            painter.setFont(QFont("Consolas", 10))
            painter.drawText(int(last_x + 6), int(last_y - 4), str(last) + "ms")

        painter.setPen(QColor("#6a8aaa"))
        painter.setFont(QFont("Segoe UI", 9))
        painter.drawText(w - 50, 14, str(int(max_val)) + "ms")
        painter.drawText(w - 50, h - 6, str(int(min_val)) + "ms")


class PingWorker(QThread):
    """后台 ping 线程。"""
    result_ready = pyqtSignal(object)

    def __init__(self, url):
        super().__init__()
        self.url = url
        self.running = True

    def run(self):
        while self.running:
            latency = self._ping()
            self.result_ready.emit(latency)
            time.sleep(INTERVAL_MS / 1000.0)

    def _ping(self):
        try:
            start = time.time()
            req = urllib.request.Request(self.url, method="GET")
            urllib.request.urlopen(req, timeout=TIMEOUT_MS / 1000.0)
            return round((time.time() - start) * 1000)
        except Exception:
            return None

    def stop(self):
        self.running = False


class MultiNodeWorker(QThread):
    """多节点延迟检测线程。"""
    result_ready = pyqtSignal(str, str, object)

    def run(self):
        for name, host in PING_TARGETS:
            latency = self._ping_host(host)
            self.result_ready.emit(name, host, latency)

    def _ping_host(self, host):
        try:
            start = time.time()
            socket.getaddrinfo(host, 443, socket.AF_INET)
            sock = socket.create_connection((host, 443), timeout=3)
            sock.close()
            return round((time.time() - start) * 1000)
        except Exception:
            return None


class AIAnalysisWorker(QThread):
    """AI 网络分析后台线程（调用 DeepSeek API）。"""
    finished_signal = pyqtSignal(str, str)  # (status, content) status: ok/empty/error

    def __init__(self, api_key, model, api_url, metrics):
        super().__init__()
        self.api_key = api_key.strip()
        self.model = model.strip() or "deepseek-chat"
        self.api_url = api_url.strip() or "https://api.deepseek.com/v1/chat/completions"
        self.metrics = metrics

    def run(self):
        if not self.api_key:
            self.finished_signal.emit("empty", "")
            return
        # 清理 API Key
        clean_key = "".join(c for c in self.api_key if c.isalnum() or c in "-_")
        if len(clean_key) < 20:
            self.finished_signal.emit("error", "API Key 格式不正确（长度应大于 20 位）")
            return

        m = self.metrics
        system_prompt = "你是一名网络质量分析专家。根据以下网络测试数据，用中文给出简洁、专业的分析报告（150字以内），重点指出问题（如延迟、抖动、丢包）并给出改进建议。"
        user_prompt = "平均延迟{:.1f}ms，最低/最高{}/{}ms，抖动{:.1f}ms，丢包率{:.1f}%。".format(
            m['avg'], m['min'], m['max'], m['jitter'], m['loss_rate'])

        try:
            req = urllib.request.Request(
                self.api_url,
                data=json.dumps({
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt}
                    ],
                    "temperature": 0.7,
                    "max_tokens": 500
                }).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + clean_key
                }
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                content = data["choices"][0]["message"]["content"]
                self.finished_signal.emit("ok", content)
        except urllib.error.HTTPError as e:
            try:
                err_body = e.read().decode("utf-8")
                self.finished_signal.emit("error", "API 错误 ({}): {}".format(e.code, err_body[:200]))
            except Exception:
                self.finished_signal.emit("error", "API 错误: HTTP {}".format(e.code))
        except Exception as e:
            self.finished_signal.emit("error", "调用失败: {}".format(str(e)))


class NetworkMonitorDialog(QDialog):
    """网络波动测试对话框 - 仿 NetPulse 深色科技风。"""

    def __init__(self, parent=None):
        super().__init__(parent)
        # 修复窗口闪烁：在构造时隐藏，构造完再显示
        self.setAttribute(Qt.WA_DontShowOnScreen, True)
        self.setWindowTitle("网络波动测试 | NetPulse")
        self.setFixedSize(800, 880)
        self.setStyleSheet("background-color: " + DARK_BG + "; color: " + TEXT_MAIN + ";")

        self.latency_history = deque(maxlen=MAX_POINTS)
        self.total_requests = 0
        self.loss_count = 0
        self.total_latency_sum = 0
        self.valid_count = 0
        self.ping_worker = None
        self.ai_worker = None

        self._build_ui()
        self.setAttribute(Qt.WA_DontShowOnScreen, False)

    def _build_ui(self):
        # 整体可滚动布局
        outer_layout = QVBoxLayout(self)
        outer_layout.setContentsMargins(0, 0, 0, 0)
        outer_layout.setSpacing(0)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setStyleSheet("QScrollArea { border: none; background: " + DARK_BG + "; }")
        outer_layout.addWidget(scroll)

        container = QWidget()
        container.setStyleSheet("background-color: " + DARK_BG + ";")
        layout = QVBoxLayout(container)
        layout.setContentsMargins(20, 20, 20, 20)
        layout.setSpacing(14)
        scroll.setWidget(container)

        # 标题
        title = QLabel("📡 牧歌的网络波动测试工具")
        title.setFont(QFont("Segoe UI", 16, QFont.DemiBold))
        title.setStyleSheet("color: " + TEXT_MAIN + ";")
        layout.addWidget(title)

        sub = QLabel("实时监测目标服务器的响应延迟与稳定性")
        sub.setFont(QFont("Segoe UI", 10))
        sub.setStyleSheet("color: " + TEXT_SUB + "; border-left: 3px solid " + ACCENT + "; padding-left: 10px;")
        layout.addWidget(sub)

        # 控制栏
        ctrl = QFrame()
        ctrl.setStyleSheet("background-color: #101b2b; border-radius: 14px; border: 1px solid " + BORDER + ";")
        ctrl_layout = QHBoxLayout(ctrl)
        ctrl_layout.setContentsMargins(12, 8, 12, 8)

        lbl = QLabel("🎯 目标")
        lbl.setFont(QFont("Segoe UI", 10))
        lbl.setStyleSheet("color: " + TEXT_SUB + ";")
        ctrl_layout.addWidget(lbl)

        self.url_input = QLineEdit("https://survoid.top")
        self.url_input.setStyleSheet(
            "QLineEdit { background-color: " + INPUT_BG + "; border: 1px solid " + BORDER +
            "; color: " + TEXT_MAIN + "; padding: 5px 10px; border-radius: 18px; font-size: 12px; }"
            "QLineEdit:focus { border-color: " + ACCENT + "; }"
        )
        ctrl_layout.addWidget(self.url_input, 1)

        self.start_btn = QPushButton("▶ 开始测试")
        self.start_btn.setCursor(Qt.PointingHandCursor)
        self.start_btn.setStyleSheet(self._btn_style(ACCENT))
        self.start_btn.clicked.connect(self.start_test)
        ctrl_layout.addWidget(self.start_btn)

        self.stop_btn = QPushButton("⏹ 停止")
        self.stop_btn.setEnabled(False)
        self.stop_btn.setCursor(Qt.PointingHandCursor)
        self.stop_btn.setStyleSheet(self._btn_style("#dc2626", disabled=True))
        self.stop_btn.clicked.connect(self.stop_test)
        ctrl_layout.addWidget(self.stop_btn)

        self.clear_btn = QPushButton("🗑 清空")
        self.clear_btn.setCursor(Qt.PointingHandCursor)
        self.clear_btn.setStyleSheet(self._btn_style("#1f3145"))
        self.clear_btn.clicked.connect(self.clear_data)
        ctrl_layout.addWidget(self.clear_btn)

        layout.addWidget(ctrl)

        # 统计卡片（3+3 布局）
        stats_frame = QFrame()
        stats_frame.setStyleSheet("QFrame { background-color: transparent; }")
        stats_layout = QGridLayout(stats_frame)
        stats_layout.setSpacing(8)
        stats_layout.setContentsMargins(0, 0, 0, 0)

        self.stat_labels = {}
        for i, (key, label_text) in enumerate([
            ("current", "当前延迟"), ("avg", "平均延迟"),
            ("minmax", "最低 / 最高"), ("loss", "丢包率"),
            ("jitter", "抖动"), ("total", "总请求"),
        ]):
            card = QFrame()
            card.setStyleSheet("QFrame { background-color: #101b2b; border-radius: 10px; border: 1px solid #26364b; }")
            card_layout = QVBoxLayout(card)
            card_layout.setAlignment(Qt.AlignCenter)
            card_layout.setSpacing(3)
            card_layout.setContentsMargins(6, 8, 6, 8)

            lbl = QLabel(label_text)
            lbl.setFont(QFont("Segoe UI", 8))
            lbl.setStyleSheet("color: #7a93b8; background: transparent;")
            lbl.setAlignment(Qt.AlignCenter)
            card_layout.addWidget(lbl)

            val = QLabel("--")
            val.setFont(QFont("Segoe UI", 14, QFont.Bold))
            val.setStyleSheet("color: " + TEXT_MAIN + "; background: transparent;")
            val.setAlignment(Qt.AlignCenter)
            card_layout.addWidget(val)

            self.stat_labels[key] = val
            stats_layout.addWidget(card, i // 3, i % 3)

        layout.addWidget(stats_frame)

        # 曲线图
        chart_label = QLabel("延迟曲线")
        chart_label.setFont(QFont("Segoe UI", 11, QFont.DemiBold))
        chart_label.setStyleSheet("color: " + TEXT_MAIN + ";")
        layout.addWidget(chart_label)

        self.chart = LatencyChart()
        layout.addWidget(self.chart)

        # 状态栏
        self.status_label = QLabel("⏸ 就绪，点击「开始测试」")
        self.status_label.setFont(QFont("Segoe UI", 9))
        self.status_label.setStyleSheet("color: " + TEXT_SUB + ";")
        layout.addWidget(self.status_label)

        # 多节点延迟检测
        node_label = QLabel("🌐 多节点延迟检测")
        node_label.setFont(QFont("Segoe UI", 11, QFont.DemiBold))
        node_label.setStyleSheet("color: " + TEXT_MAIN + ";")
        layout.addWidget(node_label)

        node_btn_row = QHBoxLayout()
        self.node_btn = QPushButton("🔍 开始检测")
        self.node_btn.setCursor(Qt.PointingHandCursor)
        self.node_btn.setStyleSheet(self._btn_style("#22c55e"))
        self.node_btn.clicked.connect(self.run_multi_node)
        node_btn_row.addWidget(self.node_btn)
        node_btn_row.addStretch()
        layout.addLayout(node_btn_row)

        # 多节点结果 - 放在固定高度容器内（避免挤掉图表）
        self.node_result = QLabel("点击「开始检测」测量到各节点的延迟。")
        self.node_result.setFont(QFont("Consolas", 9))
        self.node_result.setStyleSheet(
            "QLabel { background-color: #0b1422; border-radius: 8px; padding: 10px;"
            " color: " + TEXT_SUB + "; border: 1px solid #1f3145; }"
        )
        self.node_result.setTextFormat(Qt.RichText)  # 关键：启用 HTML 渲染
        self.node_result.setAlignment(Qt.AlignLeft | Qt.AlignTop)
        self.node_result.setWordWrap(True)
        self.node_result.setFixedHeight(120)  # 固定高度，避免挤掉图表
        layout.addWidget(self.node_result)

        # AI 分析区域
        ai_label = QLabel("🤖 AI 网络质量分析（可选）")
        ai_label.setFont(QFont("Segoe UI", 11, QFont.DemiBold))
        ai_label.setStyleSheet("color: " + TEXT_MAIN + "; margin-top: 6px;")
        layout.addWidget(ai_label)

        ai_config = QFrame()
        ai_config.setStyleSheet("QFrame { background-color: #0b1422; border-radius: 10px; border: 1px solid #1f3145; }")
        ai_config_layout = QVBoxLayout(ai_config)
        ai_config_layout.setSpacing(6)
        ai_config_layout.setContentsMargins(10, 8, 10, 8)

        cfg_row1 = QHBoxLayout()
        cfg_row1.setSpacing(8)
        lbl1 = QLabel("AI 模型:")
        lbl1.setFont(QFont("Segoe UI", 9))
        lbl1.setStyleSheet("color: " + TEXT_SUB + "; background: transparent;")
        cfg_row1.addWidget(lbl1)
        self.ai_model = QLineEdit("deepseek-chat")
        self.ai_model.setFixedWidth(120)
        self.ai_model.setStyleSheet(
            "QLineEdit { background-color: " + INPUT_BG + "; border: 1px solid " + BORDER +
            "; color: " + TEXT_MAIN + "; padding: 3px 8px; border-radius: 12px; font-size: 11px; }"
        )
        cfg_row1.addWidget(self.ai_model)

        lbl2 = QLabel("API Key:")
        lbl2.setFont(QFont("Segoe UI", 9))
        lbl2.setStyleSheet("color: " + TEXT_SUB + "; background: transparent;")
        cfg_row1.addWidget(lbl2)
        self.api_key = QLineEdit()
        self.api_key.setEchoMode(QLineEdit.Password)
        self.api_key.setPlaceholderText("sk-... (DeepSeek 等)")
        self.api_key.setStyleSheet(
            "QLineEdit { background-color: " + INPUT_BG + "; border: 1px solid " + BORDER +
            "; color: " + TEXT_MAIN + "; padding: 3px 8px; border-radius: 12px; font-size: 11px; }"
        )
        cfg_row1.addWidget(self.api_key, 1)
        ai_config_layout.addLayout(cfg_row1)

        cfg_row2 = QHBoxLayout()
        cfg_row2.setSpacing(8)
        lbl3 = QLabel("API URL:")
        lbl3.setFont(QFont("Segoe UI", 9))
        lbl3.setStyleSheet("color: " + TEXT_SUB + "; background: transparent;")
        cfg_row2.addWidget(lbl3)
        self.api_url = QLineEdit("https://api.deepseek.com/v1/chat/completions")
        self.api_url.setStyleSheet(
            "QLineEdit { background-color: " + INPUT_BG + "; border: 1px solid " + BORDER +
            "; color: " + TEXT_MAIN + "; padding: 3px 8px; border-radius: 12px; font-size: 11px; }"
        )
        cfg_row2.addWidget(self.api_url, 1)
        ai_config_layout.addLayout(cfg_row2)

        hint = QLabel("留空 API Key 则仅显示统计评级（无 AI 分析）。")
        hint.setFont(QFont("Segoe UI", 8))
        hint.setStyleSheet("color: #5a7299; background: transparent;")
        ai_config_layout.addWidget(hint)

        layout.addWidget(ai_config)

        ai_btn_row = QHBoxLayout()
        self.ai_btn = QPushButton("🧠 运行分析")
        self.ai_btn.setCursor(Qt.PointingHandCursor)
        self.ai_btn.setStyleSheet(self._btn_style("#a78bfa"))
        self.ai_btn.clicked.connect(self.run_ai_analysis)
        ai_btn_row.addWidget(self.ai_btn)

        self.ai_analyze_btn = QPushButton("📊 统计评级")
        self.ai_analyze_btn.setCursor(Qt.PointingHandCursor)
        self.ai_analyze_btn.setStyleSheet(self._btn_style("#22c55e"))
        self.ai_analyze_btn.clicked.connect(self.run_stat_analysis)
        ai_btn_row.addWidget(self.ai_analyze_btn)
        ai_btn_row.addStretch()
        layout.addLayout(ai_btn_row)

        self.ai_result = QLabel("点击「统计评级」查看分析，或填写 API Key 后点「运行分析」获取 AI 评估。")
        self.ai_result.setFont(QFont("Segoe UI", 10))
        self.ai_result.setStyleSheet(
            "QLabel { background-color: #0b1422; border-radius: 10px; padding: 12px;"
            " color: " + TEXT_MAIN + "; border-left: 4px solid " + ACCENT + "; }"
        )
        self.ai_result.setTextFormat(Qt.RichText)
        self.ai_result.setAlignment(Qt.AlignLeft | Qt.AlignTop)
        self.ai_result.setWordWrap(True)
        self.ai_result.setMinimumHeight(100)
        layout.addWidget(self.ai_result)

    def _btn_style(self, color, disabled=False):
        return (
            "QPushButton { background-color: " + color + "; color: white; border: none;"
            " border-radius: 18px; padding: 6px 14px; font-weight: 600; font-size: 11px; }"
            "QPushButton:hover { background-color: " + self._darken(color) + "; }"
            "QPushButton:disabled { opacity: 0.4; }"
        )

    def _darken(self, hex_color, factor=0.82):
        h = hex_color.lstrip('#')
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        return "#{:02x}{:02x}{:02x}".format(int(r * factor), int(g * factor), int(b * factor))

    def start_test(self):
        url = self.url_input.text().strip()
        if not url:
            return
        self.start_btn.setEnabled(False)
        self.stop_btn.setEnabled(True)
        self.url_input.setEnabled(True)
        self.status_label.setText("⏳ 测试中...")
        self.status_label.setStyleSheet("color: " + YELLOW + ";")

        self.ping_worker = PingWorker(url)
        self.ping_worker.result_ready.connect(self.on_ping_result)
        self.ping_worker.start()

    def stop_test(self):
        if self.ping_worker:
            self.ping_worker.stop()
            self.ping_worker = None
        self.start_btn.setEnabled(True)
        self.stop_btn.setEnabled(False)
        self.status_label.setText("⏸ 已暂停")
        self.status_label.setStyleSheet("color: " + TEXT_SUB + ";")

    def on_ping_result(self, latency):
        self.total_requests += 1
        if latency is None:
            self.loss_count += 1
        else:
            self.total_latency_sum += latency
            self.valid_count += 1

        self.latency_history.append(latency)
        self.chart.add_point(latency)
        self._update_stats()

        if latency is None:
            self.status_label.setText("❌ 丢包 (超时 {}ms)".format(TIMEOUT_MS))
            self.status_label.setStyleSheet("color: " + RED + ";")
        else:
            self.status_label.setText("✅ {} ms".format(latency))
            if latency < 150:
                self.status_label.setStyleSheet("color: " + GREEN + ";")
            elif latency < 400:
                self.status_label.setStyleSheet("color: " + YELLOW + ";")
            else:
                self.status_label.setStyleSheet("color: " + RED + ";")

    def _update_stats(self):
        valid = [v for v in self.latency_history if v is not None]
        total = len(self.latency_history)
        loss = total - len(valid)
        loss_rate = (loss / total * 100) if total else 0

        self.stat_labels["total"].setText(str(self.total_requests))
        self.stat_labels["loss"].setText("{:.1f}%".format(loss_rate))

        if not valid:
            for key in ["current", "avg", "minmax", "jitter"]:
                self.stat_labels[key].setText("--")
            return

        last = valid[-1]
        self.stat_labels["current"].setText("{} ms".format(last))
        self.stat_labels["current"].setStyleSheet(
            "color: " + (GREEN if last < 150 else YELLOW if last < 400 else RED) + ";")

        avg = self.total_latency_sum / max(self.valid_count, 1)
        self.stat_labels["avg"].setText("{:.0f} ms".format(avg))
        self.stat_labels["minmax"].setText("{} / {}".format(min(valid), max(valid)))

        if len(valid) > 1:
            variance = sum((v - avg) ** 2 for v in valid) / len(valid)
            self.stat_labels["jitter"].setText("{:.0f} ms".format(math.sqrt(variance)))
        else:
            self.stat_labels["jitter"].setText("0 ms")

    def clear_data(self):
        self.stop_test()
        self.latency_history.clear()
        self.total_requests = 0
        self.loss_count = 0
        self.total_latency_sum = 0
        self.valid_count = 0
        self.chart.clear()
        for key in self.stat_labels:
            self.stat_labels[key].setText("--")
        self.status_label.setText("🗑 已清空")
        self.status_label.setStyleSheet("color: " + TEXT_SUB + ";")
        self.ai_result.setText("数据已清空。")

    def run_multi_node(self):
        self.node_btn.setEnabled(False)
        self.node_btn.setText("⏳ 检测中...")
        self.node_result.setText("正在检测各节点延迟...")

        self.node_worker = MultiNodeWorker()
        self.node_worker.result_ready.connect(self.on_node_result)
        self.node_worker.finished.connect(lambda: self.node_btn.setEnabled(True))
        self.node_worker.finished.connect(lambda: self.node_btn.setText("🔍 重新检测"))
        self.node_worker.start()

    def on_node_result(self, name, host, latency):
        current = self.node_result.text()
        if latency is not None:
            color = GREEN if latency < 100 else YELLOW if latency < 300 else RED
            line = ('  <span style="color:' + color + '"><b>● ' + name +
                    " (" + host + ")</b></span> → <b>" + str(latency) + " ms</b>")
        else:
            line = ('  <span style="color:' + RED + '"><b>● ' + name +
                    " (" + host + ")</b></span> → <b>超时</b>")
        self.node_result.setText(current + "<br>" + line)
        # 滚动到底部
        # QLabel 没有直接滚动，但配合 setTextFormat(RichText) 已能正确显示

    def calculate_metrics(self):
        valid = [v for v in self.latency_history if v is not None]
        total = len(self.latency_history)
        if not valid:
            return None
        loss = total - len(valid)
        loss_rate = (loss / total * 100) if total else 0
        avg = self.total_latency_sum / max(self.valid_count, 1)
        mn, mx = min(valid), max(valid)
        if len(valid) > 1:
            variance = sum((v - avg) ** 2 for v in valid) / len(valid)
            jitter = math.sqrt(variance)
        else:
            jitter = 0
        # 评级
        rating, rating_class, suggestion = "", "", ""
        if avg < 50 and loss_rate == 0 and jitter < 30:
            rating, rating_class, suggestion = "优秀", "excellent", "网络质量极佳，非常稳定，适合所有应用。"
        elif avg < 150 and loss_rate < 1 and jitter < 80:
            rating, rating_class, suggestion = "良好", "good", "网络稳定，日常浏览、视频、游戏体验流畅。"
        elif avg < 300 and loss_rate < 5 and jitter < 200:
            rating, rating_class, suggestion = "一般", "fair", "网络存在一定延迟，但尚可接受，可能影响实时对战游戏。"
        elif jitter >= 200:
            rating, rating_class, suggestion = "较差（波动大）", "poor", "网络抖动较大，可能严重影响实时应用，建议检查本地网络或路由。"
        else:
            rating, rating_class, suggestion = "较差", "poor", "网络延迟过高或丢包严重，请检查服务器状态或本地连接。"
        return {
            "avg": avg, "min": mn, "max": mx, "jitter": jitter,
            "loss_rate": loss_rate, "total": total,
            "rating": rating, "rating_class": rating_class, "suggestion": suggestion
        }

    def run_stat_analysis(self):
        m = self.calculate_metrics()
        if not m:
            self.ai_result.setText('⚠️ 没有有效的延迟数据，请先运行测试。')
            return
        rating_colors = {"excellent": GREEN, "good": "#a3e635", "fair": YELLOW, "poor": RED}
        rc = rating_colors.get(m['rating_class'], TEXT_MAIN)
        html = (
            "📊 <b>统计摘要</b>（基于 " + str(m['total']) + " 次请求）<br><br>"
            "• 平均延迟：<b>{:.1f} ms</b><br>"
            "• 最低 / 最高：<b>{} / {} ms</b><br>"
            "• 抖动（标准差）：<b>{:.1f} ms</b><br>"
            "• 丢包率：<b>{:.1f}%</b><br><br>"
            "🏷️ 评级：<b style='color:" + rc + "'>" + m['rating'] + "</b><br>"
            "💡 建议：" + m['suggestion'] + "<br><br>"
            "💬 提示：填写 API Key 后点「运行分析」可获取 AI 智能评估。"
        )
        self.ai_result.setText(html)

    def run_ai_analysis(self):
        m = self.calculate_metrics()
        if not m:
            self.ai_result.setText('⚠️ 没有有效的延迟数据，请先运行测试。')
            return
        api_key = self.api_key.text()
        if not api_key.strip():
            self.ai_result.setText('ℹ️ 未配置 API Key，先填写后再次运行。<br>（可点「统计评级」查看基础分析）')
            return
        self.ai_btn.setEnabled(False)
        self.ai_btn.setText("⏳ AI 分析中...")
        # 先显示基础统计
        rating_colors = {"excellent": GREEN, "good": "#a3e635", "fair": YELLOW, "poor": RED}
        rc = rating_colors.get(m['rating_class'], TEXT_MAIN)
        base = (
            "📊 <b>统计摘要</b><br>"
            "• 平均 <b>{:.1f}</b> ms · 最低/最高 <b>{}/{}</b> ms<br>"
            "• 抖动 <b>{:.1f}</b> ms · 丢包率 <b>{:.1f}%</b><br>"
            "• 评级：<b style='color:" + rc + "'>" + m['rating'] + "</b><br><br>"
            "⏳ 正在调用 AI 分析..."
        ).format(m['avg'], m['min'], m['max'], m['jitter'], m['loss_rate'])
        self.ai_result.setText(base)

        self.ai_worker = AIAnalysisWorker(
            api_key, self.ai_model.text(), self.api_url.text(), m
        )
        self.ai_worker.finished_signal.connect(self.on_ai_result)
        self.ai_worker.start()

    def on_ai_result(self, status, content):
        self.ai_btn.setEnabled(True)
        self.ai_btn.setText("🧠 运行分析")
        m = self.calculate_metrics()
        rating_colors = {"excellent": GREEN, "good": "#a3e635", "fair": YELLOW, "poor": RED}
        rc = rating_colors.get(m['rating_class'], TEXT_MAIN) if m else TEXT_MAIN
        if status == "ok":
            html = (
                "🤖 <b style='color:#60a5fa'>AI 分析结果：</b><br><br>"
                + content.replace("\n", "<br>") +
                "<br><br><span style='color:" + TEXT_SUB + ";'>📊 本地统计：平均 " +
                "{:.1f}ms · 抖动 {:.1f}ms · 丢包 {:.1f}%</span>".format(
                    m['avg'], m['jitter'], m['loss_rate']) if m else ""
            )
        elif status == "empty":
            html = "ℹ️ 未配置 API Key，仅显示统计评级。"
        else:
            html = '⚠️ <b style="color:' + RED + '">AI 分析失败</b>：' + content
        self.ai_result.setText(html)

    def closeEvent(self, event):
        if self.ping_worker:
            self.ping_worker.stop()
        if hasattr(self, 'ai_worker') and self.ai_worker:
            self.ai_worker.terminate()
        event.accept()
