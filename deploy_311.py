#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""3.0.11 服务器部署：
1) SFTP 上传安装包到 /www/wwwroot/8.153.36.132/prts-web/PRTS_Setup_v3.0.11.exe
2) 服务器端 sha256 校验
3) 备份 update.json -> update.json.bak.3.0.10 后原子替换为 3.0.11 清单
4) HTTP 验证清单与安装包可访问
凭据从环境变量 PRTS_SSH 读，不在代码中出现。"""
import os
import sys
import hashlib
import paramiko

HOST = "8.153.36.132"
LOCAL_EXE = r"F:\output\prts\installer_output\PRTS_Setup_v3.0.11.exe"
LOCAL_JSON = r"F:\output\prts\update.json"
REMOTE_DIR = "/www/wwwroot/8.153.36.132/prts-web"
REMOTE_EXE = REMOTE_DIR + "/PRTS_Setup_v3.0.11.exe"
REMOTE_JSON = REMOTE_DIR + "/update.json"
EXPECT_SHA = "e629e86720134a3f3aa838c5928013b44a697cff9c42a7d02c451791c2be6ede"


def out(msg):
    sys.stdout.buffer.write((msg + "\n").encode("utf-8"))
    sys.stdout.flush()


local_sha = hashlib.sha256(open(LOCAL_EXE, "rb").read()).hexdigest()
if local_sha != EXPECT_SHA:
    out("LOCAL_SHA_MISMATCH " + local_sha)
    sys.exit(1)
out("local sha256 OK")

# 凭据：PRTS_SSH=user:pass
cred = os.environ.get("PRTS_SSH", "")
if ":" not in cred:
    out("NO_CRED_ENV")
    sys.exit(1)
user, pwd = cred.split(":", 1)

ssh = paramiko.SSHClient()
ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
ssh.connect(HOST, username=user, password=pwd, timeout=30)


def run(cmd, timeout=120):
    _, o, e = ssh.exec_command(cmd, timeout=timeout)
    return o.read().decode("utf-8", "ignore").strip(), e.read().decode("utf-8", "ignore").strip()


sftp = ssh.open_sftp()

# 1) 上传安装包（覆盖同名临时文件，完成后改名）
tmp = REMOTE_EXE + ".tmp311"
out("uploading installer (335MB) ...")
sftp.put(LOCAL_EXE, tmp)
run("mv {} {}".format(tmp, REMOTE_EXE))

# 2) 校验
rsha, _ = run("sha256sum {} | awk '{{print $1}}'".format(REMOTE_EXE))
out("remote sha256: " + rsha)
if rsha != EXPECT_SHA:
    out("REMOTE_SHA_MISMATCH")
    sys.exit(1)

# 3) 备份并替换 update.json
run("cp -f {0} {0}.bak.3.0.10".format(REMOTE_JSON))
sftp.put(LOCAL_JSON, REMOTE_JSON + ".new311")
run("mv {} {}.new311".format(REMOTE_JSON, REMOTE_JSON))

# 4) HTTP 验证
code_body, _ = run(
    "curl -s -o /dev/null -w '%{http_code}' https://survoid.top/prts-web/update.json")
code_exe, _ = run(
    "curl -s -o /dev/null -w '%{http_code}' -I https://survoid.top/prts-web/PRTS_Setup_v3.0.11.exe")
ver, _ = run("curl -s https://survoid.top/prts-web/update.json | grep -o '\"version\": \"[^\"]*\"'")
out("manifest http: " + code_body + " | installer http: " + code_exe + " | " + ver)

sftp.close()
ssh.close()
out("SERVER_DEPLOY_DONE")
