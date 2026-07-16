# -*- coding: utf-8 -*-
"""
PRTS v2.2 垃圾文件清理 - 类 Geek 强制删除 + 注册表依赖项检查。

功能：
  1. 扫描临时文件、空文件夹、浏览器缓存
  2. 强制删除（占用也能删，用 takeown + icacls 提权）
  3. 注册表依赖项检查（扫描残留的卸载信息）
  4. 扫描结果列表，可勾选清理
  5. 清理进度和结果报告
"""
import os
import shutil
import subprocess
import tempfile
import winreg
import ctypes

from PyQt5.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QFrame, QTreeWidget, QTreeWidgetItem, QProgressBar,
    QCheckBox, QHeaderView, QMessageBox
)
from PyQt5.QtCore import Qt, QThread, pyqtSignal
from PyQt5.QtGui import QFont, QColor

DARK_BG = "#0b1120"
CARD_BG = "#1a2332"
BORDER = "#2d3a4f"
ACCENT = "#3b82f6"
TEXT_MAIN = "#e8edf5"
TEXT_SUB = "#8aa1c9"
GREEN = "#4ade80"
YELLOW = "#facc15"
RED = "#f87171"

# 扫描目标
SCAN_TARGETS = {
    "Windows 临时文件": os.path.join(os.environ.get('WINDIR', 'C:\\Windows'), 'Temp'),
    "用户临时文件": tempfile.gettempdir(),
    "预读取文件": os.path.join(os.environ.get('WINDIR', 'C:\\Windows'), 'Prefetch'),
    "Windows 更新缓存": os.path.join(os.environ.get('WINDIR', 'C:\\Windows'), 'SoftwareDistribution\\Download'),
}


class ScanWorker(QThread):
    """后台扫描线程。"""
    progress = pyqtSignal(str)
    found_junk = pyqtSignal(str, str, int)  # (路径, 类型, 大小KB)
    found_empty = pyqtSignal(str)  # 空文件夹路径
    found_reg = pyqtSignal(str, str)  # (注册表项, 显示名)
    finished_scan = pyqtSignal(int, int, int)  # (垃圾数, 空文件夹数, 注册表数)

    def run(self):
        junk_count = 0
        empty_count = 0
        reg_count = 0

        # 扫描垃圾文件
        for name, path in SCAN_TARGETS.items():
            self.progress.emit("扫描 {}...".format(name))
            if not os.path.exists(path):
                continue
            try:
                for root, dirs, files in os.walk(path):
                    for f in files:
                        try:
                            fp = os.path.join(root, f)
                            size = os.path.getsize(fp) // 1024
                            self.found_junk.emit(fp, name, size)
                            junk_count += 1
                        except (OSError, PermissionError):
                            pass
                    # 检查空文件夹
                    for d in dirs:
                        dp = os.path.join(root, d)
                        try:
                            if not os.listdir(dp):
                                self.found_empty.emit(dp)
                                empty_count += 1
                        except (OSError, PermissionError):
                            pass
            except (OSError, PermissionError):
                pass

        # 扫描注册表残留
        self.progress.emit("扫描注册表残留项...")
        reg_count = self._scan_registry()

        self.finished_scan.emit(junk_count, empty_count, reg_count)

    def _scan_registry(self):
        count = 0
        uninstall_keys = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        ]
        for hive, key_path in uninstall_keys:
            try:
                key = winreg.OpenKey(hive, key_path)
                i = 0
                while True:
                    try:
                        subkey_name = winreg.EnumKey(key, i)
                        subkey = winreg.OpenKey(key, subkey_name)
                        try:
                            display_name, _ = winreg.QueryValueEx(subkey, "DisplayName")
                            install_loc = ""
                            try:
                                install_loc, _ = winreg.QueryValueEx(subkey, "InstallLocation")
                            except FileNotFoundError:
                                pass
                            # 检查 InstallLocation 是否为空或路径不存在
                            if not install_loc or (install_loc and not os.path.exists(install_loc)):
                                self.found_reg.emit(
                                    "{}\\{}".format(key_path, subkey_name),
                                    "{} (路径不存在或为空)".format(display_name)
                                )
                                count += 1
                        except FileNotFoundError:
                            pass
                        finally:
                            winreg.CloseKey(subkey)
                        i += 1
                    except OSError:
                        break
                winreg.CloseKey(key)
            except FileNotFoundError:
                pass
        return count


class CleanWorker(QThread):
    """后台清理线程。"""
    progress = pyqtSignal(int, int)  # (当前, 总数)
    item_done = pyqtSignal(str, bool, str)  # (路径, 成功, 消息)
    finished_clean = pyqtSignal(int, int)  # (成功数, 失败数)

    def __init__(self, junk_paths, empty_paths, reg_keys):
        super().__init__()
        self.junk_paths = junk_paths
        self.empty_paths = empty_paths
        self.reg_keys = reg_keys

    def run(self):
        success = 0
        fail = 0
        total = len(self.junk_paths) + len(self.empty_paths) + len(self.reg_keys)
        current = 0

        # 删除垃圾文件
        for path in self.junk_paths:
            current += 1
            self.progress.emit(current, total)
            ok, msg = self._force_delete_file(path)
            self.item_done.emit(path, ok, msg)
            if ok:
                success += 1
            else:
                fail += 1

        # 删除空文件夹
        for path in self.empty_paths:
            current += 1
            self.progress.emit(current, total)
            ok, msg = self._force_delete_dir(path)
            self.item_done.emit(path, ok, msg)
            if ok:
                success += 1
            else:
                fail += 1

        # 清理注册表
        for reg_path in self.reg_keys:
            current += 1
            self.progress.emit(current, total)
            ok, msg = self._delete_reg(reg_path)
            self.item_done.emit(reg_path, ok, msg)
            if ok:
                success += 1
            else:
                fail += 1

        self.finished_clean.emit(success, fail)

    def _force_delete_file(self, path):
        try:
            os.chmod(path, 0o777)
            os.remove(path)
            return True, "已删除"
        except PermissionError:
            # 强制删除：takeown + icacls + del
            try:
                subprocess.run('takeown /f "{}" /d Y'.format(path), shell=True,
                             capture_output=True, timeout=10)
                subprocess.run('icacls "{}" /grant administrators:F'.format(path), shell=True,
                             capture_output=True, timeout=10)
                subprocess.run('del /f /q "{}"'.format(path), shell=True,
                             capture_output=True, timeout=10)
                if not os.path.exists(path):
                    return True, "强制删除成功"
                return False, "文件被占用，无法删除"
            except Exception as e:
                return False, str(e)
        except Exception as e:
            return False, str(e)

    def _force_delete_dir(self, path):
        try:
            os.rmdir(path)
            return True, "已删除"
        except Exception:
            try:
                subprocess.run('rd /s /q "{}"'.format(path), shell=True,
                             capture_output=True, timeout=10)
                if not os.path.exists(path):
                    return True, "强制删除成功"
                return False, "文件夹非空或被占用"
            except Exception as e:
                return False, str(e)

    def _delete_reg(self, reg_path):
        try:
            # 解析注册表路径
            parts = reg_path.split('\\')
            hive_map = {
                'HKEY_LOCAL_MACHINE': winreg.HKEY_LOCAL_MACHINE,
                'HKEY_CURRENT_USER': winreg.HKEY_CURRENT_USER,
            }
            hive_name = parts[0]
            subkey = '\\'.join(parts[1:])
            hive = hive_map.get(hive_name, winreg.HKEY_LOCAL_MACHINE)
            winreg.DeleteKey(hive, subkey)
            return True, "注册表项已删除"
        except Exception as e:
            return False, str(e)


class JunkCleanerDialog(QDialog):
    """垃圾文件清理对话框。"""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle("垃圾文件清理")
        self.setFixedSize(820, 720)
        self.setStyleSheet("background-color: {}; color: {};".format(DARK_BG, TEXT_MAIN))

        self.scan_worker = None
        self.clean_worker = None
        self._build_ui()

    def _build_ui(self):
        layout = QVBoxLayout(self)
        layout.setContentsMargins(24, 24, 24, 24)
        layout.setSpacing(16)

        # 标题
        title = QLabel("🧹 垃圾文件清理")
        title.setFont(QFont("Segoe UI", 18, QFont.DemiBold))
        layout.addWidget(title)

        sub = QLabel("强制删除垃圾文件、空文件夹，检查注册表残留依赖项")
        sub.setFont(QFont("Segoe UI", 11))
        sub.setStyleSheet("color: {}; border-left: 3px solid {}; padding-left: 10px;".format(TEXT_SUB, ACCENT))
        layout.addWidget(sub)

        # 按钮栏
        btn_row = QHBoxLayout()
        self.scan_btn = QPushButton("🔍 开始扫描")
        self.scan_btn.setCursor(Qt.PointingHandCursor)
        self.scan_btn.setStyleSheet(self._btn_style(ACCENT))
        self.scan_btn.clicked.connect(self.start_scan)
        btn_row.addWidget(self.scan_btn)

        self.clean_btn = QPushButton("🗑 清理选中项")
        self.clean_btn.setEnabled(False)
        self.clean_btn.setCursor(Qt.PointingHandCursor)
        self.clean_btn.setStyleSheet(self._btn_style("#dc2626", disabled=True))
        self.clean_btn.clicked.connect(self.start_clean)
        btn_row.addWidget(self.clean_btn)

        self.select_all_btn = QPushButton("☑ 全选")
        self.select_all_btn.setCursor(Qt.PointingHandCursor)
        self.select_all_btn.setStyleSheet(self._btn_style("#1f3145"))
        self.select_all_btn.clicked.connect(self.select_all)
        btn_row.addWidget(self.select_all_btn)

        btn_row.addStretch()
        layout.addLayout(btn_row)

        # 统计
        self.stats_label = QLabel("就绪，点击「开始扫描」")
        self.stats_label.setFont(QFont("Segoe UI", 10))
        self.stats_label.setStyleSheet("color: {};".format(TEXT_SUB))
        layout.addWidget(self.stats_label)

        # 进度条
        self.progress = QProgressBar()
        self.progress.setVisible(False)
        self.progress.setStyleSheet(
            "QProgressBar { background-color: #101b2b; border: 1px solid " + BORDER +
            "; border-radius: 8px; text-align: center; color: " + TEXT_MAIN + "; height: 24px; }"
            "QProgressBar::chunk { background-color: " + ACCENT + "; border-radius: 8px; }"
        )
        layout.addWidget(self.progress)

        # 结果树
        self.tree = QTreeWidget()
        self.tree.setStyleSheet(
            "QTreeWidget { background-color: #0b1422; border: 1px solid #1f3145; border-radius: 12px;"
            " color: " + TEXT_MAIN + "; font-size: 12px; padding: 8px; }"
            "QTreeWidget::item { padding: 4px 0; }"
            "QTreeWidget::item:selected { background-color: #1a2a40; }"
            "QHeaderView::section { background-color: #101b2b; color: " + TEXT_SUB +
            "; border: none; padding: 6px; font-weight: 600; }"
        )
        self.tree.setHeaderLabels(["类型", "路径 / 名称", "大小", "状态"])
        self.tree.header().resizeSection(0, 120)
        self.tree.header().resizeSection(1, 380)
        self.tree.header().resizeSection(2, 80)
        self.tree.header().resizeSection(3, 100)
        layout.addWidget(self.tree, 1)

    def _btn_style(self, color, disabled=False):
        return """
            QPushButton {{
                background-color: {}; color: white; border: none;
                border-radius: 20px; padding: 8px 18px; font-weight: 600;
            }}
            QPushButton:disabled {{ opacity: 0.4; }}
            QPushButton:hover {{ background-color: {}; }}
        """.format(color, self._darken(color))

    def _darken(self, hex_color, factor=0.82):
        h = hex_color.lstrip('#')
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        return "#{:02x}{:02x}{:02x}".format(int(r * factor), int(g * factor), int(b * factor))

    def start_scan(self):
        self.tree.clear()
        self.scan_btn.setEnabled(False)
        self.scan_btn.setText("⏳ 扫描中...")
        self.progress.setVisible(True)
        self.progress.setRange(0, 0)  # 不确定进度
        self.stats_label.setText("正在扫描...")

        self.scan_worker = ScanWorker()
        self.scan_worker.progress.connect(lambda msg: self.stats_label.setText(msg))
        self.scan_worker.found_junk.connect(lambda path, cat, size: self._add_item("垃圾文件", path, "{} KB".format(size), cat))
        self.scan_worker.found_empty.connect(lambda path: self._add_item("空文件夹", path, "--", "空目录"))
        self.scan_worker.found_reg.connect(lambda reg, name: self._add_item("注册表残留", name, "--", reg))
        self.scan_worker.finished_scan.connect(self.on_scan_done)
        self.scan_worker.start()

    def _add_item(self, type_text, path, size, category):
        item = QTreeWidgetItem([type_text, path, size, "待清理"])
        item.setCheckState(0, Qt.Checked)
        item.setToolTip(1, category)
        if type_text == "垃圾文件":
            item.setForeground(0, QColor(YELLOW))
        elif type_text == "空文件夹":
            item.setForeground(0, QColor("#60a5fa"))
        else:
            item.setForeground(0, QColor(RED))
        self.tree.addTopLevelItem(item)

    def on_scan_done(self, junk, empty, reg):
        self.progress.setVisible(False)
        self.scan_btn.setEnabled(True)
        self.scan_btn.setText("🔍 重新扫描")
        self.clean_btn.setEnabled(True)
        self.clean_btn.setStyleSheet(self._btn_style("#dc2626"))
        self.stats_label.setText(
            "扫描完成：{} 个垃圾文件，{} 个空文件夹，{} 个注册表残留".format(junk, empty, reg))

    def select_all(self):
        for i in range(self.tree.topLevelItemCount()):
            item = self.tree.topLevelItem(i)
            item.setCheckState(0, Qt.Checked if item.checkState(0) == Qt.Unchecked else Qt.Unchecked)

    def start_clean(self):
        junk_paths = []
        empty_paths = []
        reg_keys = []

        for i in range(self.tree.topLevelItemCount()):
            item = self.tree.topLevelItem(i)
            if item.checkState(0) != Qt.Checked:
                continue
            type_text = item.text(0)
            path = item.text(1)
            tooltip = item.toolTip(1) if item.toolTip(1) else path
            if type_text == "垃圾文件":
                junk_paths.append(path)
            elif type_text == "空文件夹":
                empty_paths.append(path)
            else:
                reg_keys.append(tooltip)

        if not junk_paths and not empty_paths and not reg_keys:
            return

        reply = QMessageBox.question(self, "确认清理",
            "确定要清理选中的 {} 个项目吗？\n此操作不可撤销！".format(
                len(junk_paths) + len(empty_paths) + len(reg_keys)),
            QMessageBox.Yes | QMessageBox.No)
        if reply != QMessageBox.Yes:
            return

        self.clean_btn.setEnabled(False)
        self.progress.setVisible(True)
        self.progress.setRange(0, 100)

        self.clean_worker = CleanWorker(junk_paths, empty_paths, reg_keys)
        self.clean_worker.progress.connect(
            lambda cur, total: self.progress.setValue(int(cur / total * 100)))
        self.clean_worker.item_done.connect(self._on_item_cleaned)
        self.clean_worker.finished_clean.connect(self.on_clean_done)
        self.clean_worker.start()

    def _on_item_cleaned(self, path, ok, msg):
        for i in range(self.tree.topLevelItemCount()):
            item = self.tree.topLevelItem(i)
            if item.text(1) == path:
                if ok:
                    item.setText(3, "✓ 已清理")
                    item.setForeground(3, QColor(GREEN))
                else:
                    item.setText(3, "✗ 失败")
                    item.setForeground(3, QColor(RED))
                    item.setToolTip(3, msg)
                break

    def on_clean_done(self, success, fail):
        self.progress.setVisible(False)
        self.clean_btn.setEnabled(True)
        self.stats_label.setText(
            "清理完成：成功 {} 项，失败 {} 项".format(success, fail))
        QMessageBox.information(self, "清理完成",
            "成功清理 {} 项\n失败 {} 项\n\n失败的项可能是被系统占用或需要更高权限。".format(success, fail))

    def closeEvent(self, event):
        if self.scan_worker:
            self.scan_worker.terminate()
        if self.clean_worker:
            self.clean_worker.terminate()
        event.accept()
