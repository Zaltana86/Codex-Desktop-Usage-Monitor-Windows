## 本次更新

- 在 Codex 输入区查看轮次、本轮 Token 和会话累计 Token。展开面板可查看最近 20 轮明细。
- 汇总主会话和已识别的子 Agent，分别列出普通输入、缓存读取、普通输出和推理输出。子任务小计已包含在总量中。
- 在「计费设置」中选择「Token 输出速度」，查看按生成时长加权的本轮平均速度。
- 可以按模型设置人民币单价。不预设渠道，未启用价格时只显示用量。已保存的旧计费设置会自动迁移到当前用户的本地配置文件。
- 修复部分子 Agent 只在响应记录中标明归属时漏算费用，以及中断后平均速度缺少主会话样本的问题。

## 安装和升级

需要 Windows 10 或 11、Codex Desktop 和 Node.js 22 以上版本。

1. 下载下方名称以 `codex-token-monitor-windows-` 开头的 ZIP，解压到本地。
2. 在解压后的项目目录运行 `pwsh -NoProfile -File .\install.ps1`。只有 Windows PowerShell 时可用 `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1`。
3. 正常退出 Codex，双击桌面 **Codex Token Monitor**。

从原版切换需要手动安装一次。新版保留原版快捷方式，沿用本机配置与用量记录。默认安装的正式版只从本仓库检查更新，直接运行源码不会自动更新。
