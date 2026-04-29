# -*- coding: utf-8 -*-
import os
import sys

def resource_path(relative_path):
    """获取资源文件的绝对路径，兼容开发环境和 PyInstaller 打包后环境"""
    if hasattr(sys, '_MEIPASS'):
        # 打包后，资源在临时目录 _MEIPASS 中
        return os.path.join(sys._MEIPASS, relative_path)
    # 开发环境，资源在当前目录
    return os.path.join(os.path.abspath("."), relative_path)