## 本次更新

- 「用量与费用」新增会话平均输出速度，可与本轮速度直接对照。会话平均按有效生成时长加权，覆盖全部可读取的有效轮次，包含已归属的子 Agent，排除等待和工具执行时间。监视条仍显示本轮速度。
- 新对话首页的监视条按已选顺序显示零值，保留名称和单位，例如 `第 0 轮`、`本轮 0K`、`累计 0K`。收到用量记录后自动更新。
- 切换四个标签页时，面板大小和位置保持不变。轮次明细或子任务内容较多时，可在面板内滚动查看。
- 调小监视条字号、减轻字重，保留绿色轮次提示。窄窗口下，多项指标可分两行显示。

## 安装和升级

需要 Windows 10 或 11、Codex Desktop 和 Node.js 22 以上版本。

1. 下载下方名称以 `codex-token-monitor-windows-` 开头的 ZIP，解压到本地。
2. 在解压后的项目目录运行 `pwsh -NoProfile -File .\install.ps1`。只有 Windows PowerShell 时可用 `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1`。
3. 正常退出 Codex，双击桌面 **Codex Token Monitor**。

从原版切换需要手动安装一次。新版保留原版快捷方式，沿用本机配置与用量记录。默认安装的正式版只从本仓库检查更新，直接运行源码不会自动更新。
