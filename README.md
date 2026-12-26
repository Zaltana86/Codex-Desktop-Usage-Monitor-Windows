# Codex Token Monitor for Windows

[![最新正式版](https://img.shields.io/github/v/release/Zaltana86/Codex-Desktop-Usage-Monitor-Windows)](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/releases/latest)
[![Windows CI](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/actions/workflows/ci.yml/badge.svg)](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/actions/workflows/ci.yml)

在 Codex 桌面端的输入框旁查看本轮和累计 Token、子任务和安全审核用量、耗时、平均输出速度与自定义费用估算。本项目是非官方项目。

![v3.7.0 功能图解：从状态栏查看本轮和累计 Token、估算费用与平均输出速度，展开面板查看子 Agent 小计、轮次明细和计费设置](https://raw.githubusercontent.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/main/docs/images/token-monitor-v3.7.0.png)

*图中使用模拟数据。点击输入框旁的状态栏即可展开面板。在「计费设置」中启用单价后，面板会显示估算费用。*

1. 需要 Windows 10/11、Codex Desktop 和 Node.js 22 以上版本。[下载最新正式版](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/releases/latest)，选择名称以 `codex-token-monitor-windows-` 开头的 ZIP 并解压。
2. 在解压后的项目目录运行 `pwsh -NoProfile -File .\install.ps1`。只有 Windows PowerShell 时可用 `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1`。
3. 正常退出 Codex，双击桌面 **Codex Token Monitor**。打开有用量记录的会话即可查看状态栏。

从上游版切换需要手动安装一次。程序放在 `%LOCALAPPDATA%\Programs\CodexTokenMonitor\<版本>`，原版快捷方式和源码目录会保留。两个版本沿用同一用户数据目录，使用时请选定一个入口启动。

## 查看轮次和估算费用

输入区默认显示轮次、本轮 Token 和会话累计 Token。新用户没有预设计费渠道。启用价格后才显示本轮和累计费用。点状态栏打开面板，切换四个标签页时面板大小和位置保持不变，内容较多时可在面板内滚动。

- **用量与费用** 对照本轮和累计的普通输入、缓存读取、普通输出和推理输出。缓存命中率按缓存读取占总输入的比例计算。
- **耗时** 「轮次明细」按分、秒显示每轮耗时。「会话累计」卡片在请求数后显示全部轮次的总耗时，包括工具执行时间，排除两轮之间的空闲时间。并行子 Agent 不重复计时。
- **轮次明细** 显示最近 20 轮，按新到旧排列。累计覆盖本机当前会话可读取的全部轮次。工具调用不会单独增加轮次，新请求的用量随本机日志更新。本轮和累计均含已识别的子 Agent，费用按各自模型计算后汇总。子任务小计已经包含在总额中。
- **安全审核** 在「用量与费用」查看 Guardian 本轮和累计用量、费用。监视条总额已包含这些请求，无需手动相加。只有日志明确关联到本会话的审核才会计入。上游标注的 Low 只表示推理强度，不能单独用来判定审核请求。
- **逐笔舍入** 上游按每笔请求结算到小数点后 6 位时，在「计费设置」中勾选对应渠道的「逐笔舍入」，点「保存并重算」。每次请求的总费用先四舍五入到 6 位小数再累计。默认关闭。[如何核对上游扣费](docs/troubleshooting.md#核对会话费用与上游扣费)
- **计费设置** 点「＋ 添加价格」，填写渠道名称、模型 ID 和每百万 Token 的四项人民币单价，勾选启用后点「保存并重算」。停用或移除全部渠道并保存即可隐藏费用，Token 统计不受影响。模型 ID 为星号的通用价适用于所有未单独配置的模型。指定模型优先，忽略大小写。最多保存 20 条价格，同一模型可保留多个渠道，切换时先取消旧渠道再勾选新渠道。价格可填零，最多 6 位小数。
- **阶梯计费** 有长上下文加价时，在对应渠道勾选「阶梯计费」，填入输入阈值和二档的四项单价，再点「保存并重算」。单次输入含缓存，严格超过阈值才按二档计算整笔请求。「用量与费用」可查看本轮和会话累计的二档请求次数。[如何查第二档价格](docs/data-sources.md#查询和填写第二档价格)
- **输出速度** 在「用量与费用」中对照本轮速度和会话平均速度（tok/s）。会话平均按有效生成时长加权，包含本轮及所有可读取的历史轮次，含已归属的子 Agent。等待和工具执行时间不计入。缺少有效样本的读数显示横线。在「计费设置」勾选「Token 输出速度」并点「保存并重算」，可将本轮速度固定到状态栏。
- **排列状态栏** 在计费设置中依次勾选字段，取消后重选即可移到末尾。取消「在输入框显示轮次和费用」可恢复原版状态栏。「原版面板」保留订阅和子 Agent 等原有功能。

渠道、单价和状态栏字段保存在当前 Windows 用户的 `%LOCALAPPDATA%\CodexUsageMonitor\pricing.json`，无需手动创建，升级时保留。首次使用新版时，监视器会自动迁移旧版已保存的计费设置。所有会话按当前启用的价格重算，不保存历史费率或读取渠道账单。未勾选阶梯计费的渠道仍按固定单价计算。额外倍率和缓存写入加价需自行核对。未匹配价格、分类不全的费用显示为横线。详情见 [轮次统计口径](docs/data-sources.md#主会话轮次和费用)。

---

## 订阅与其他指标

**在 Codex 输入框旁查看剩余额度、重置倒计时、Token 用量和输出速度。** 长任务因额度耗尽中断时，还可以设置额度恢复后自动续跑。

![极简监视条显示会话累计 1.86 亿 Token、缓存命中率 93.6%、5 小时额度剩余 75%、距重置 4h30m、综合输出速度 42.6 tok/s 和首字延迟 1.8s](docs/images/monitor-minimal.png)

切换至原版状态栏后，图中从左到右依次是 **当前会话累计 Token、综合缓存命中率、5 小时剩余额度、距重置、综合输出速度、首字延迟**。点击监视条，按想要的顺序勾选指标即可调整。

查看官方订阅和本机用量 **无需 API Key**。

[让 Codex 帮我安装](#1-三步开始使用) · [下载正式版](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/releases/latest) · [更新日志](CHANGELOG.md)

## 点开监视条，查看用量和速度

![v3.5.7 展开面板，对比主 Agent 和子 Agent 的用量，同时显示两个周期的重置倒计时、近 7 天小时活跃度和四个称号](docs/images/monitor-expanded.png)

*本页使用 v3.5.7 在 Windows 上渲染的界面截图。输入框为模拟环境，账号用量、预测、项目和会话均为演示数据。面板勾选的六项与上方极简监视条一一对应。*

**怎么看重置倒计时？** 图中 5 小时额度还剩 75%，再过 `4h30m` 重置。7 天额度还剩 64%，再过 `2d5h` 重置。悬停可查看本地日期和时刻。单独勾选「距重置」时，优先显示 5 小时窗口的倒计时，缺少该时间时显示 7 天窗口的倒计时。

| 常见问题 | 面板里能看到什么 |
| --- | --- |
| **新对话还没发消息，能看用量吗？** | 可以。新对话首页按已选顺序显示零值，例如 `第 0 轮`、`本轮 0K`、`累计 0K`。启用计费并勾选费用、请求数后，还会显示 `¥0.0000` 和 `0 次请求`。收到用量记录后自动更新。原版状态栏仍显示账户数据，会话指标暂时显示 `--`。 |
| **额度还够吗？** | 查看 Codex 的 5 小时和 7 天剩余额度、重置倒计时、免费重置次数和最早到期时间。悬停可查看具体重置时间。 |
| **子 Agent 用了多少？** | 「本会话」按综合、主 Agent、子 Agent 对照累计和上轮 Token、缓存命中率与输出速度。悬停 Token 可查看子 Agent 用量前五名，合计仍包含全部子 Agent。勾选任意一格即可固定到监视条。 |
| **侧边聊天怎么算？** | 主聊天和侧边聊天的监视条都在各自的输入框工具栏内，分别显示 Token、速度和子 Agent 用量。两边共用账户额度和指标勾选，侧聊在「会话明细」中单独列出。 |
| **综合输出速度怎么算？** | 只相加正在生成且有有效读数的 Agent 速度。只有主 Agent 生成时，综合速度就等于主 Agent 速度。全部等待或结束时，保留最后的有效读数并淡化。单批生成时间不足 1 秒时跳过测速，用量照常统计。 |
| **回答慢在哪里？** | 「首字延迟」显示开始输出前等了多久。「正文输出速度」估算主会话生成文字的速度。「输出速度」还计入推理和工具调用指令的生成，排除工具执行等等待时间。 |
| **额度最近降得快吗？** | 在监视条展开面板中点「历史」，回看近 30 天的用量和额度变化。 |
| **Credits 还剩多少？** | 在「官方订阅」看余额和今日消耗，悬停余额可看未舍入的数值和采样时间。会话延迟上报旧余额时，符合条件的账户快照可用于估算今日消耗，标「估」的数值可能漏计采样区间外的消耗。「本会话」仍只显示能归属当前对话的消耗。详见[计算依据](docs/data-sources.md#credits-的采样与归属)。 |
| **哪些时段最忙？** | 看面板底部的「小时活跃度」，悬停或用方向键查看每小时的 Token 用量。点左右箭头切换四张图表。 |
| **额度用完了怎么办？** | 为长任务开启[额度恢复续跑](#3-额度恢复续跑什么时候触发)，恢复后自动向原对话发送「继续」或自定义消息。 |

<details>
<summary>查看带指标名称的普通模式</summary>

![普通模式显示会话 Token、5 小时剩余额度、重置倒计时和正文输出速度](docs/images/monitor-collapsed.png)

在「设置」里关闭「极简模式」，即可在数字旁显示指标名称。

</details>

「小时活跃度」右下方保留四个位置，分别展示作息、工作节奏、Token 和 Agent 使用习惯。共 52 个称号。例如，3 次连亮 23 点和次日 0 点可以达成「跨日接力」。一周新建至少 100 个子 Agent，且每天都有新建，可以达成「一人公司」。

同一类只选最高档，不同类型的称号通常每 3 个自然日轮换一次。悬停或按 Tab 聚焦，查看「同时达成」和[判定依据](docs/data-sources.md#用量历史图的采集范围)。

## 在侧边栏回顾用量

点击「插件」或「自动化」下方的 **用量统计**，查看 Token 趋势、小时热力图、项目与模型排行、订阅额度和会话明细。再次点击或按 Esc 关闭。入口默认显示，可在监视条的「设置 → 用量统计面板」中关闭。

**会话明细** 支持按会话名称、项目或 ID 搜索。每个主会话包含它发起的子 Agent 用量，悬停 Token 可查看精确总量和主、子 Agent 小计。要和监视条的会话累计对照，请选择「全部」并清除日期筛选。

在 **项目 → 模型** 图上悬停，能看到每个模型用了该项目多少 Token。点击项目或 **活跃日历** 中的日期，下方明细会切换到相应的会话。选中日期后，表中只统计当天的 Token、轮次和工具调用，顶部总数仍覆盖所选周期。

默认查看近 30 天，也可选今天、近 7、14、90、180、365 天或 **全部**。时间按本地自然日计算。「全部」汇总本机能读到的会话及归档日志，缺失的日志无法补计。官方累计 Token 和当前会话指标单独显示，不随时间范围改变。

**小时热力图** 跟随上方时间范围，页底的 **近一年 Token 活动** 固定覆盖含今天在内的 365 天。悬停、点选或用方向键查看用量。两张图各自按用量分五档，灰色斜纹表示没有采集记录。

只在打开面板时读取统计数据，首次查看长周期可能需要几秒。Token 数与监视条统一使用万、亿，排行和图表按原始数值计算。

<details>
<summary>查看近 30 天用量统计和近一年活动热力图</summary>

![用量统计的项目流向、活跃日历、小时与年度热力图和会话明细](docs/images/usage-dashboard.png)

*示例中，近 30 天的本机用量为 4.72 亿 Token，当前会话累计 1.86 亿。侧栏的「订阅额度」保留具体重置时间，可与监视条倒计时对照。*

</details>

## 1. 三步开始使用

1. 把下面这句话发给已登录的 Windows 版 Codex。

   ```text
   请帮我安装 https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows 的最新正式版，按仓库 AGENTS.md 操作，验证桌面快捷方式，保留当前 Codex 会话。
   ```

2. 安装完成后，正常退出 Codex。
3. 从桌面的 **Codex Token Monitor** 快捷方式启动。以后也用这个入口，原生图标不会启动监视器。

<details>
<summary>系统要求与手动安装</summary>

支持 Windows 10/11 的 Microsoft Store 版和非 Store 版 Codex。需要 Node.js 22+，推荐 PowerShell 7。

下载并解压[最新正式版](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/releases/latest)的 Windows ZIP，在解压目录运行 `pwsh -NoProfile -File .\install.ps1`，然后按上面的第 2、3 步启动。详见[安装与验证说明](AGENTS.md)。

监视器通过本机回环地址连接 Codex，不修改应用文件、登录信息或模型配置。遇到安全软件拦截时，请先核对下载来源和拦截记录，切勿直接关闭杀毒软件。

</details>

## 2. 把常看的数字留在输入框旁

点击监视条展开面板，**按想要的顺序勾选指标**，再点一次收起。鼠标悬停在名称或数值上，就能看到来源和计算方法。

- **日常使用**　勾选「7 天剩余」「距重置」和「累计 Token」的综合列。原先勾选的「重置时间」会自动改为「距重置」，顺序不变。
- **倒计时**　满一天显示天和小时，不足一天显示小时和分钟，最后一分钟显示 `<1m`。到点后显示 `--`，等待官方返回新的重置时间。无需打开「倒计时可视化」，该选项控制的是刷新进度环。
- **本会话**　所有对话都按综合、主 Agent、子 Agent 三列展示 Token、缓存命中率和输出速度。没有子 Agent 时，综合与主 Agent 的读数相同。每格都能单独勾选，切换对话时保留勾选和顺序。
- **缓存和速度**　综合缓存命中率按各 Agent 的输入 Token 加权。三列「输出速度」各自按可计时的生成片段计算，并行生成的重叠时间只算一次。等工具执行或下一批输出时，读数保持不变。
- **速度的深浅**　新一轮还没有数据时，淡色数字暂留上一轮速度。等待工具或回答结束时，最近的有效读数也会变淡。主 Agent 和子 Agent 分别判断，任一方恢复生成时，综合速度恢复正常颜色。首字延迟始终单独计时。
- **观察长任务**　加上「上次回答消耗 Token」和「自动压缩上下文次数」。勾选「额度恢复续跑」左侧的方框，就能直接在监视条上开关续跑。

首次安装默认开启 **极简模式、30 秒刷新、自动更新、用量图表和用量统计面板**。倒计时可视化、English UI 和 API 栏默认关闭。升级或重装时保留已有设置。

在「原版面板 → 官方订阅 → 设置」里可切换普通模式（最多 8 项）或极简模式（最多 14 项）。关闭「30 秒刷新」后，订阅和 API 每 60 秒刷新一次。标准安装版每 24 小时最多检查一次本仓库的正式 Release，校验安装包后自动安装。可在这里关闭自动更新。直接运行源码或使用自定义安装目录时，自动更新始终停用，不会更改正式版的开关。

## 3. 额度恢复续跑什么时候触发

**每个对话单独开启，默认关闭。** 在「本会话」底部找到「额度恢复续跑」框，打开标题右侧的开关。任务已因额度耗尽中断时也能开启。

左侧勾选框只控制开关是否显示在监视条上。鼠标悬停在右侧开关上可查看当前对话的续跑状态。消息排队或发送遇到问题时，框内会显示提示。

监视器运行时，以下三个条件都满足才会向**原对话**发送一次「继续」或自定义消息。

1. 原任务因官方额度耗尽（`usage_limit_exceeded`）停止，之后没有开始新一轮。
2. 同一账号的新读数确认受限周期已恢复，其他主额度窗口也有剩余。即使 5 小时额度已满，周额度仍为零时也会继续等。
3. Codex 可以接收消息。支持官方队列时，会先等已有消息处理完。

手动开始新一轮或关闭开关会取消等待。倒计时归零和社区预测都不会触发续跑。[查看排队与重试说明](docs/troubleshooting.md#8-额度恢复后没有自动续跑)

<details>
<summary>更多数据源与读数说明</summary>

- **官方订阅**　「今日 Token」统计本机订阅用量，「近7天 Token」和累计值以官方汇总为基准。Pro 的 5 小时项显示 `--`，请看 7 天窗口。红灯表示本次读取失败，显示的可能是上次成功值。
- **社区预测**　[Codex Reset Observatory](https://github.com/gussuri/codex-reset-observatory) 提供重置概率、预告和 Tibo 动态（`latestTiboActivity`），仅供参考。动态在预测栏内放不下时才会折叠，可点「展开」阅读全文或打开原帖。
- **第三方 API**　默认隐藏。在「设置」中打开「API 栏」，点击对应栏目的「配置」。API 账户可查账户余额和请求日志，首次配置需服务地址、数字用户 ID、访问令牌和累计 Token 基准。API Key 可查单个密钥的限额、到期时间和请求状态，取决于服务商接口。请在[本机配置面板](docs/images/configure-api-key.png)填写密钥，由 Windows DPAPI 加密保存，切勿发到聊天里。

</details>

[指标与计算方法](docs/data-sources.md) · [启动与更新排障](docs/troubleshooting.md) · [发版指南](https://github.com/Zaltana86/Codex-Desktop-Usage-Monitor-Windows/blob/main/docs/releasing.md)

## 上游贡献者

<table>
  <tr>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/jhaoclass">
        <img src="https://avatars.githubusercontent.com/u/127275417?s=128" width="64" height="64" alt="jhaoclass"><br>
        <strong>@jhaoclass</strong>
      </a><br>
      侧边栏用量统计<br>与会话分析<br>
      <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/19">PR #19</a> · <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/20">PR #20</a>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Cheap-Cheer">
        <img src="https://avatars.githubusercontent.com/u/111098017?s=128" width="64" height="64" alt="Cheap-Cheer"><br>
        <strong>@Cheap-Cheer</strong>
      </a><br>
      修复 Dot 输入框遮挡<br>改进 Credits 显示与估算<br>
      <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/17">PR #17</a> · <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/22">PR #22</a> · <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/25">PR #25</a>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Peytonlukm">
        <img src="https://avatars.githubusercontent.com/u/274372511?s=128" width="64" height="64" alt="Peytonlukm"><br>
        <strong>@Peytonlukm</strong>
      </a><br>
      支持识别英文输入框<br>Work with ChatGPT<br>
      <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/13">PR #13</a>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/arccat-114">
        <img src="https://avatars.githubusercontent.com/u/214633032?s=128" width="64" height="64" alt="arccat-114"><br>
        <strong>@arccat-114</strong>
      </a><br>
      改进 PowerShell 7 下的<br>商店版 Codex 检测<br>
      <a href="https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/pull/7">PR #7</a>
    </td>
  </tr>
</table>

---

原项目 [Codex Usage Monitor](https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows) 由 [+羊](https://github.com/JiaYang-BUAA) 发起和维护，[Codex](https://github.com/codex) 协作开发。运行时注入思路源自 [Fei-Away/Codex-Dream-Skin](https://github.com/Fei-Away/Codex-Dream-Skin)。[MIT License](LICENSE) · [第三方说明](NOTICE.md)
