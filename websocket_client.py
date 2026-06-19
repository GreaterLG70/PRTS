# -*- coding: utf-8 -*-
import json
import threading
import time
import websocket
import logging
<<<<<<< HEAD
from system_tools import delayed_shutdown, shutdown_now

logger = logging.getLogger("PRTS")

class PRTSWebSocketClient:
    def __init__(self, server_url, client_id, on_message_callback=None):
        self.url = server_url
        self.client_id = client_id
        self.on_message_callback = on_message_callback
        self.ws = None
        self.running = False
        self.connected = False
=======
from PyQt5.QtCore import QObject, pyqtSignal

logger = logging.getLogger("PRTS")

class PRTSWebSocketClient(QObject):
    connected = pyqtSignal()
    disconnected = pyqtSignal()
    message_received = pyqtSignal(dict)
    shutdown_triggered = pyqtSignal(int, str)  # delay, message

    def __init__(self, server_url, client_id):
        super().__init__()
        self.url = server_url
        self.client_id = client_id
        self.ws = None
        self.running = False
        self._connected = False

    @property
    def is_connected(self):
        return self._connected
>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32

    def start(self):
        self.running = True
        self._connect()

    def _connect(self):
        if not self.running:
            return
        self.ws = websocket.WebSocketApp(
            self.url,
            on_open=self._on_open,
            on_message=self._on_message,
            on_error=self._on_error,
            on_close=self._on_close
        )
        threading.Thread(target=self.ws.run_forever, daemon=True).start()

    def _on_open(self, ws):
<<<<<<< HEAD
        self.connected = True
        logger.info("WebSocket 连接成功")
=======
        self._connected = True
        logger.info("WebSocket 连接成功")
        self.connected.emit()
>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32
        ws.send(json.dumps({"type": "register", "client_id": self.client_id}))
        threading.Thread(target=self._heartbeat, daemon=True).start()

    def _heartbeat(self):
<<<<<<< HEAD
        while self.running and self.connected:
=======
        while self.running and self._connected:
>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32
            time.sleep(30)
            try:
                if self.ws and self.ws.sock and self.ws.sock.connected:
                    self.ws.send(json.dumps({"type": "ping"}))
<<<<<<< HEAD
            except Exception as e:
                logger.warning(f"心跳发送失败: {e}")
=======
            except:
>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32
                break

    def _on_message(self, ws, message):
        try:
            data = json.loads(message)
        except:
            return
        logger.debug(f"收到消息: {data}")
<<<<<<< HEAD

        # 处理立即关机指令（兼容旧版）
        if data.get("action") == "shutdown":
            logger.info("收到立即关机指令")
            shutdown_now()

        # 处理延迟关机指令（小爱同学使用）
        elif data.get("action") == "delayed_shutdown":
            delay = data.get("delay", 30)
            msg = data.get("message", "远程关机指令")
            logger.info(f"收到延迟关机指令，{delay}秒后执行")
            threading.Thread(target=delayed_shutdown, args=(delay, msg), daemon=True).start()

        if self.on_message_callback:
            self.on_message_callback(data)
=======
        if data.get("action") == "shutdown":
            self.shutdown_triggered.emit(0, "立即关机")
        elif data.get("action") == "delayed_shutdown":
            delay = data.get("delay", 30)
            msg = data.get("message", "远程关机指令")
            self.shutdown_triggered.emit(delay, msg)
        self.message_received.emit(data)
>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32

    def _on_error(self, ws, error):
        logger.error(f"WebSocket 错误: {error}")

<<<<<<< HEAD
    def _on_close(self, ws, close_status_code, close_msg):
        self.connected = False
        logger.warning("WebSocket 连接关闭，5秒后重连...")
=======
    def _on_close(self, ws, code, msg):
        self._connected = False
        logger.warning("WebSocket 连接关闭，5秒后重连...")
        self.disconnected.emit()
>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32
        if self.running:
            time.sleep(5)
            self._connect()

<<<<<<< HEAD
=======
    def send(self, data):
        if self.ws and self._connected:
            self.ws.send(json.dumps(data))

>>>>>>> fd37f70e3b65714c851450ee09c9572944ee1e32
    def stop(self):
        self.running = False
        if self.ws:
            self.ws.close()
        logger.info("WebSocket 客户端已停止")