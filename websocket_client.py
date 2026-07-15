# -*- coding: utf-8 -*-
"""PRTS WebSocket 客户端 - 基于 PyQt5 信号的远程指令接收端"""
import json
import threading
import time
import logging
import websocket
from PyQt5.QtCore import QObject, pyqtSignal

logger = logging.getLogger("PRTS")


class PRTSWebSocketClient(QObject):
    """WebSocket 客户端，通过 Qt 信号向 UI 层推送事件。

    信号:
        connected          -> 连接成功
        disconnected       -> 连接断开
        shutdown_triggered -> (delay:int, message:str) 关机指令
                              delay=0 表示立即关机，>0 表示倒计时秒数
    """
    connected = pyqtSignal()
    disconnected = pyqtSignal()
    shutdown_triggered = pyqtSignal(int, str)

    def __init__(self, server_url, client_id, parent=None):
        super().__init__(parent)
        self.url = server_url
        self.client_id = client_id
        self.ws = None
        self.running = False
        self._connected = False

    @property
    def is_connected(self):
        return self._connected

    # ---------- 生命周期 ----------
    def start(self):
        self.running = True
        self._connect()

    def stop(self):
        self.running = False
        if self.ws:
            try:
                self.ws.close()
            except Exception:
                pass
        logger.info("WebSocket 客户端已停止")

    def send(self, data):
        """发送 dict（自动转 JSON）。"""
        try:
            self.ws.send(json.dumps(data))
        except Exception as e:
            logger.error(f"发送消息失败: {e}")

    # ---------- 内部连接逻辑 ----------
    def _connect(self):
        if not self.running:
            return
        self.ws = websocket.WebSocketApp(
            self.url,
            on_open=self._on_open,
            on_message=self._on_message,
            on_error=self._on_error,
            on_close=self._on_close,
        )
        threading.Thread(target=self.ws.run_forever, daemon=True).start()

    def _on_open(self, ws):
        self._connected = True
        logger.info("WebSocket 连接成功")
        ws.send(json.dumps({"type": "register", "client_id": self.client_id}))
        self.connected.emit()
        threading.Thread(target=self._heartbeat, daemon=True).start()

    def _heartbeat(self):
        while self.running and self._connected:
            time.sleep(30)
            try:
                if self.ws and self.ws.sock and self.ws.sock.connected:
                    self.ws.send(json.dumps({"type": "ping"}))
            except Exception as e:
                logger.warning(f"心跳发送失败: {e}")
                break

    def _on_message(self, ws, message):
        try:
            data = json.loads(message)
        except Exception:
            return
        logger.debug(f"收到消息: {data}")

        action = data.get("action")
        if action == "shutdown":
            # 立即关机
            logger.info("收到立即关机指令")
            self.shutdown_triggered.emit(0, data.get("message", "远程关机指令"))
        elif action == "delayed_shutdown":
            # 延迟关机（小爱同学等触发）
            delay = int(data.get("delay", 30))
            msg = data.get("message", "远程关机指令")
            logger.info(f"收到延迟关机指令，{delay}秒后执行")
            self.shutdown_triggered.emit(delay, msg)

    def _on_error(self, ws, error):
        logger.error(f"WebSocket 错误: {error}")

    def _on_close(self, ws, close_status_code, close_msg):
        self._connected = False
        self.disconnected.emit()
        logger.warning("WebSocket 连接关闭，5秒后重连...")
        if self.running:
            time.sleep(5)
            self._connect()
