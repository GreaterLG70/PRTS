#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打 3.0.11 全量绿色版 zip：exe + WebView2Loader + 配置/文档/资源 + PaddleOCR-json 引擎。
与安装包同源、同目录结构，解压双击 PRTS.exe 即用（图片识别也直接可用）。"""
import os
import zipfile
import sys

ROOT = r"F:\output\prts"
OUT = os.path.join(ROOT, "PRTS_v3.0.11_portable_full.zip")

# (源相对路径或目录, zip 内目标路径前缀)
FILES = [
    ("src-tauri/target/release/prts_v3.exe", "PRTS.exe"),
    ("src-tauri/target/release/WebView2Loader.dll", "WebView2Loader.dll"),
    ("config.ini", "config.ini"),
    ("README.txt", "README.txt"),
    ("更新日志.txt", "更新日志.txt"),
    ("绿色版使用说明.txt", "绿色版使用说明.txt"),
]
DIRS = [
    ("resources", "resources"),
    ("PaddleOCR-json", "PaddleOCR-json"),
]

EXCLUDE_TOP = {"logs", "__pycache__", ".git"}


def add_dir(zf, src, prefix):
    n = 0
    for root, dirs, files in os.walk(os.path.join(ROOT, src)):
        dirs[:] = [d for d in dirs if d not in EXCLUDE_TOP]
        for f in files:
            fp = os.path.join(root, f)
            arc = os.path.join(prefix, os.path.relpath(fp, os.path.join(ROOT, src)))
            zf.write(fp, arc)
            n += 1
    return n


def main():
    if os.path.exists(OUT):
        os.remove(OUT)
    n = 0
    total = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for src, dst in FILES:
            fp = os.path.join(ROOT, src)
            assert os.path.exists(fp), "missing: " + fp
            zf.write(fp, dst)
            n += 1
            total += os.path.getsize(fp)
        for src, dst in DIRS:
            n += add_dir(zf, src, dst)
            # 累计体积
    for src, dst in DIRS:
        for root, dirs, files in os.walk(os.path.join(ROOT, src)):
            dirs[:] = [d for d in dirs if d not in EXCLUDE_TOP]
            for f in files:
                total += os.path.getsize(os.path.join(root, f))
    size = os.path.getsize(OUT)
    sys.stdout.buffer.write(
        f"[GREEN-FULL] files={n} raw_total={total/1048576:.1f}MB zip={size/1048576:.1f}MB -> {OUT}\n".encode("utf-8")
    )


if __name__ == "__main__":
    main()
