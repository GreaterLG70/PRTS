# PRTS

> 远程控制工具 · 系统管理 · 网络工具

## v2.2.0 更新

### 新增功能
- **网络波动测试**：仿 NetPulse 深色科技风，实时延迟曲线图 + 多节点检测 + AI 分析
- **后台占用检查**：Top 15 进程柱状图，CPU/内存切换，非阻塞刷新
- **垃圾文件清理**：强制删除（takeown+icacls）+ 注册表残留检查
- **左侧栏导航**：头像 + 首页/定时关机/系统管理/网络工具/实用工具
- **个人中心**：头像上传 + 资料编辑，同步到服务器
- **深色/白天模式切换**

### UI 改进
- 登录窗口：白底圆框图标，回车快捷登录
- 主界面：左上角圆形头像（点击展开菜单）
- 首页：作者信息（B站/QQ/Gitee/博客）
- 深色/白天双主题，半透明毛玻璃卡片
- PRTS 终端风格配色

### 技术细节
- Python 3.6+ 兼容（CentOS 7 友好）
- PyQt5 GUI + websocket-client 通信
- UAC 管理员提权（后台占用/强制删除需要）
- paintEvent 缓存背景（拖动不闪烁）
- AvatarWidget 自定义组件（真圆形头像）

## 开发者
- 牧歌
- 个人博客：[survoid.top](https://survoid.top)
- B站：[space.bilibili.com/406215067](https://space.bilibili.com/406215067)
- Gitee：[gitee.com/smooge/prts](https://gitee.com/smooge/prts)
