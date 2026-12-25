# 发布 Codex Token Monitor

在 Windows 源码仓库的 `main` 分支操作。需要 Git、PowerShell 7、Node.js 22 以上版本，以及能向本仓库推送分支和标签的 Git 账户。首次开发先执行 `npm ci`。自动发布使用 GitHub Actions 自带的令牌，无需把个人令牌写入仓库。

1. 提交本次要发布的功能和测试，确认 `origin` 指向 `Zaltana86/Codex-Desktop-Usage-Monitor-Windows`。上游仓库仅用于同步参考。
2. 覆盖根目录的 `description.md`，只写本次面向用户的变化、安装步骤及必要的迁移说明。保留这个文件未暂存。不要写个人渠道、密钥或机器路径。
3. 以新版本 3.7.1 为例，在项目根目录执行以下命令。第一行仅预检，第二行会创建提交并公开发布。

```powershell
pwsh -NoProfile -File .\scripts\release.ps1 -Version 3.7.1 -DryRun
pwsh -NoProfile -File .\scripts\release.ps1 -Version 3.7.1
```

脚本检查分支、远端和标签，更新 VERSION、包清单、锁文件、界面和客户端版本，将说明归档到 CHANGELOG，运行全套测试，再创建提交及带注释的标签。默认以一次原子推送更新 main 和标签。加 `-LocalOnly` 只创建本地提交和标签。

## 确认发布

普通推送只运行 Windows CI。推送 `vX.Y.Z` 标签后，在 [Build Release](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/actions/workflows/release.yml) 查看结果。工作流校验标签对应提交已在 main、版本一致、说明非空，然后在 Windows 上测试、打包和模拟更新包校验。发布任务只接收 ZIP 和发布说明，核对草稿中的说明与 SHA-256 后发布为正式版。

检查 [最新 Release](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/releases/latest) 的版本、正文及唯一的 Windows ZIP。正式安装版会在下次检查时发现新版。源码版不会自动拉取新代码。

## 中断后恢复

- 预检未通过时先核对 `git status`、本地和远程标签。不要覆盖已存在的版本。
- 测试失败时脚本会保留尚未提交的版本文件。检查具体错误，修复后复测。只在确认改动为本次生成时才撤回生成的版本变更，保留自己编写的说明再重试。
- 已有本地标签时先核对 `git rev-parse HEAD` 与 `git rev-parse 'v3.7.1^{commit}'`。确认是同一提交且远端尚无此标签后，可运行 `git push --atomic origin main refs/tags/v3.7.1`。
- 构建遇到临时故障且尚未创建 Release 时，可在 Actions 重跑。已经有同名草稿时先核对草稿及附件，工作流拒绝覆盖。已公开的版本需另发更高版本修复。
