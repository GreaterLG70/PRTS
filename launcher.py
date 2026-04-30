# -*- coding: utf-8 -*-
import sys
import os
import subprocess

def main():
    # 关键：获取 exe 文件所在的真实目录（无论是开发环境还是打包后）
    if getattr(sys, 'frozen', False):
        base_dir = os.path.dirname(sys.executable)
    else:
        base_dir = os.path.dirname(os.path.abspath(__file__))

    # 嵌入式 Python 解释器路径（优先使用 pythonw.exe 避免黑框）
    python_exe = os.path.join(base_dir, 'python', 'pythonw.exe')
    if not os.path.exists(python_exe):
        python_exe = os.path.join(base_dir, 'python', 'python.exe')

    # 主程序脚本路径
    main_script = os.path.join(base_dir, 'main.py')

    # 如果主程序不存在，尝试记录错误
    if not os.path.exists(main_script):
        with open(os.path.join(base_dir, 'launcher_error.log'), 'a', encoding='utf-8') as f:
            f.write(f"[错误] 找不到主程序: {main_script}\n")
        sys.exit(1)

    try:
        subprocess.Popen(
            [python_exe, main_script],
            cwd=base_dir,
            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == 'win32' else 0,
            close_fds=True
        )
    except Exception as e:
        with open(os.path.join(base_dir, 'launcher_error.log'), 'a', encoding='utf-8') as f:
            f.write(f"[异常] 启动失败: {str(e)}\n")
        sys.exit(1)

if __name__ == '__main__':
    main()