# 桌面通知 · DeepSeek Harness 插件

[![check](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml/badge.svg)](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml)

[English](README.en.md) | 中文

回合结束时、以及有工具调用等待审批时弹出 Windows 通知；另外提供一个常驻桌面的红绿灯挂件，不用翻通知中心也能看到当前是空闲、忙碌还是等你。

![Windows 通知](docs/screenshot.png)

## 两个组件

这个包在插件面板里展开后是两个独立开关，可以只开一个：

| 组件 | 做什么 |
|---|---|
| **桌面通知**（Desktop notifications） | 回合结束 / 失败 / 等待审批 / 等待回答时弹一条 Windows toast |
| **桌面红绿灯**（Desktop status light） | 置顶小挂件：空闲绿色、回合运行中红色、等待审批或回答时黄色 |

### 通知

| 事件 | 通知标题 | 第二行 |
|---|---|---|
| 回合正常结束 | `DeepSeek Harness · 回合完成` | 会话标题 |
| 回合出错 / 被阻止 / 达到输出上限 | `DeepSeek Harness · 回合失败` 等 | 会话标题 |
| 工具调用等待审批 | `DeepSeek Harness · 等待审批` | `工具名 · 会话标题` |
| 请求你回答（`ask_user_question`） | `DeepSeek Harness · 需要你的输入` | 会话标题 |
| 你手动中止的回合、子会话（subagent） | 不通知 | — |

会话还没有标题时，第二行退回工作目录名。

**点击通知会打开或聚焦 DeepSeek Harness**：插件常驻一个 PowerShell 监听器（`toast-listener.ps1`），它发出通知后保持 ToastNotification 对象存活，并订阅进程内的 `Activated` 事件——点击**仍显示在屏幕上的通知横幅**时触发，由 `focus.ps1` 把主窗口显示并拉到前台（收进托盘或最小化的窗口都能恢复）。应用没运行时则启动它。Windows 10 实测：横幅收起进入通知中心之后再点可能无效（未打包应用的系统限制）。它不会定位到具体会话。

### 红绿灯

![红绿灯挂件](docs/widget.png)

- 默认在屏幕右上角；**拖动**可移动，位置记在 `position.json`，下次启动还原。
- **左键点击**打开/聚焦 DSH；**右键**有「打开 DeepSeek Harness」和「退出挂件」。
- 状态取所有会话的聚合：有等待（审批或提问）→ 黄，否则有回合在跑 → 红，否则 → 绿。
- 挂件是一个独立的 `powershell.exe` 小窗口（WinForms），约 40–80 MB；插件停用时会被一并结束。
- 如果状态文件超过 90 秒没有更新（插件已经退出），挂件会自己关闭。

## 安装

在 DSH 的 **插件 → 添加插件** 里填安装地址，三选一：

```
github:zhaoguoqin/dsh-desktop-notifications      # 直装 GitHub，无需发 npm
dsh-desktop-notifications@1.3.0                 # 发布到 npm 之后
E:\path\to\dsh-desktop-notifications            # 本地目录（绝对路径）
```

装好后在 **插件** 里展开 *Desktop notifications*，按需要开关「桌面通知」和「桌面红绿灯」两个组件。换成新版本如果没生效，重启一次桌面应用。

## 要求

- Windows 10/11，且 `powershell.exe` 在 `PATH` 上。
- DeepSeek Harness `0.2.2-rc.x` 或 `0.3.0-rc.x`（`engines.dsh`：`>=0.2.2-rc.3 <0.3.0 || >=0.3.0-rc.1 <0.4.0`）。
- 通知身份来自安装包在开始菜单快捷方式上注册的 AppUserModelID `com.deepseek.dsh`；自编译/便携版可以用 `DSH_NOTIFY_APP_ID` 覆盖。
- 通知点击由常驻的 `toast-listener.ps1` 收到 `Activated` 事件后调用 `focus.ps1`；`dsh-notify:` 协议（`HKCU\Software\Classes\dsh-notify`）仍注册给红绿灯挂件点击用。

## 工作原理

两个组件都是 **Host 插件**，不依赖页面存活：

**通知**（`index.js`）

1. 监听 `session/event` 里的 `turn/end`，按 `reason` 决定是否通知、用哪句文案。
2. 监听 `approval/request` 和 `user-questions/request` 瀑布，并**必须 `prepend`**：桌面的 UI 是终结型应答者，注册在它后面的监听永远轮不到。
3. 把通知请求（JSON，一行一条）通过 stdin 发给常驻的 `toast-listener.ps1`；它用 WinRT `ToastNotificationManager`（AUMID 取安装包注册的身份）弹出普通 toast，保持对象存活并订阅 `Activated`，点击横幅时启动 `focus.ps1` 显示并聚焦窗口。用户文本放在 JSON 里，不拼进脚本源码。
4. 会话标题取自 `ctx.sessionTitle.get(session)` 返回的快照的 `.title`。

**红绿灯**（`widget.js` + `widget.ps1`）

1. 用 `turn/start`、`turn/end` 和两个等待瀑布维护状态；每 5 秒按 `agents` 名册对账一次，插件重载期间错过的边界事件也能自愈。
2. 把聚合状态写进 `%LOCALAPPDATA%\dsh-desktop-notifications\state.json`（含 `updatedAt` 心跳）。
3. `widget.ps1` 是常驻的 WinForms 小窗，每 250ms 读一次状态文件；用命名互斥量保证单实例，自己写 `widget.pid` 供插件停用时回收。

## 配置

无需配置，启用即可。两个可选环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `DSH_NOTIFY_LOCALE` | 系统语言 | `zh` 或 `en`，决定通知文案语言 |
| `DSH_NOTIFY_APP_ID` | `com.deepseek.dsh` | 覆盖 toast 来源身份 |

## 文件与隐私

- 不发起任何网络请求，不收集遥测。
- 只在 `%LOCALAPPDATA%\dsh-desktop-notifications\` 写三个小文件：`state.json`（挂件状态，5 秒一次心跳）、`position.json`（挂件位置）、`widget.pid`（挂件进程号）。
- 通知文本只经过进程环境变量传给 `powershell.exe`。
- 只读取本地会话事件、会话标题和 agent 名册。

## 已知限制

- 点击通知 / 挂件只会打开应用并聚焦窗口，**不会跳到具体会话**。
- 每条通知起一个 `powershell.exe`，大约 1 秒开销；红绿灯另有一个常驻 `powershell.exe`。
- 只支持 Windows；其他平台静默（红绿灯不会启动）。
- 不会在窗口处于前台时自动静音。
- 红绿灯置顶显示，全屏游戏/视频上也会出现；不需要时右键退出，或在插件面板关掉「桌面红绿灯」。

## 开发

```powershell
# 语法与清单检查
node --check index.js
node --check widget.js
node -e "JSON.parse(require('node:fs').readFileSync('package.json','utf8'))"

# 本地安装（在 DSH 插件面板填绝对路径）
E:\path\to\dsh-desktop-notifications
```

改完 `.js` 后在插件面板里停用再启用即可重载；`widget.ps1` 含中文，编辑后要保留 **UTF-8 BOM**（PowerShell 5.1 否则按 ANSI 解析）。想确认通知是否真的投递，可以去通知中心看，或查
`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`。

## 许可证

[MIT](LICENSE)
