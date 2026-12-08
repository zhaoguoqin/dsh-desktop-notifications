# 桌面通知 · DeepSeek Harness 插件

[![check](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml/badge.svg)](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml)

[English](README.en.md) | 中文

回合结束时、以及有工具调用等待审批时，让 Windows 弹出通知 —— 即使 Harness 窗口已经最小化或收进系统托盘。

![Windows 通知](docs/screenshot.png)

## 它做什么

| 事件 | 通知标题 | 第二行 |
|---|---|---|
| 回合正常结束 | `DeepSeek Harness · 回合完成` | 会话标题 |
| 回合出错 / 被阻止 / 达到输出上限 | `DeepSeek Harness · 回合失败` 等 | 会话标题 |
| 工具调用等待审批 | `DeepSeek Harness · 等待审批` | `工具名 · 会话标题` |
| 你手动中止的回合、子会话（subagent） | 不通知 | — |

会话还没有标题时，第二行退回工作目录名。

## 安装

在 DSH 的 **插件 → 添加插件** 里填安装地址，三选一：

```
github:zhaoguoqin/dsh-desktop-notifications      # 直装 GitHub，无需发 npm
dsh-desktop-notifications@1.2.0                 # 发布到 npm 之后
E:\path\to\dsh-desktop-notifications            # 本地目录（绝对路径）
```

装好后确认 **插件** 列表里 *Desktop notifications* 是启用状态。换成新版本如果没生效，重启一次桌面应用。

## 要求

- Windows 10/11，且 `powershell.exe` 在 `PATH` 上。
- DeepSeek Harness `0.2.2-rc.x`（`package.json` 里以 `engines.dsh` 声明）。
- 通知身份来自安装包在开始菜单快捷方式上注册的 AppUserModelID `com.deepseek.dsh`；自编译/便携版可以用 `DSH_NOTIFY_APP_ID` 覆盖。

## 工作原理

插件是 **Host 插件**，不依赖页面存活：

1. 监听 `session/event` 里的 `turn/end`，按 `reason` 决定是否通知、用哪句文案。
2. 监听 `approval/request` 瀑布，并**必须 `prepend`**：桌面的审批 UI 是终结型应答者，注册在它后面的监听永远轮不到。
3. 用一次 `powershell.exe -EncodedCommand` 调 WinRT `ToastNotificationManager`，AUMID 取安装包注册的身份。用户文本全部通过环境变量传入，不拼进脚本。
4. 会话标题取自 `ctx.sessionTitle.get(session)` 返回的快照的 `.title`。

## 配置

无需配置，启用即可。两个可选环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `DSH_NOTIFY_LOCALE` | 系统语言 | `zh` 或 `en`，决定通知文案语言 |
| `DSH_NOTIFY_APP_ID` | `com.deepseek.dsh` | 覆盖 toast 来源身份 |

## 已知限制

- **不能点击跳转**：通知只是提醒，没有 COM 激活器，不会把窗口拉到前台或定位到会话。
- 每条通知起一个 `powershell.exe`，大约 1 秒开销；连续多个回合会各起一个。
- 只支持 Windows；其他平台静默。
- 只对"回合结束"和"审批"发通知，不覆盖提问（`ask_user_question`）等其他交互。
- 不会在窗口处于前台时自动静音。

## 隐私

- 不发起任何网络请求，不收集遥测。
- 不写入任何文件；通知内容只经过进程环境变量传给 `powershell.exe`。
- 只读取本地会话事件与会话标题。

## 开发

```powershell
# 语法与清单检查
node --check index.js
node -e "JSON.parse(require('node:fs').readFileSync('package.json','utf8'))"

# 本地安装（在 DSH 插件面板填绝对路径）
E:\path\to\dsh-desktop-notifications
```

改完 `index.js` 后，在插件面板里停用再启用即可重新加载模块。想确认通知是否真的投递，可以去通知中心看，或查
`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`。

## 许可证

[MIT](LICENSE)
