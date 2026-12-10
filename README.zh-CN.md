# hs2-keymap

在 macOS 上用 Hammerspoon 2 重映射快捷键：Caps Lock 可作 Hyper 键，支持应用专属规则和本地网页编辑。

[English](README.md)

按住 Caps Lock，再按 `H`、`J`、`K`、`L` 就能移动光标。同一个快捷键也能在不同应用里执行不同动作。规则在浏览器里修改，保存即生效，不必重载 Hammerspoon 2。

## 内容列表

- [安装](#安装)
- [使用说明](#使用说明)
- [内置键位](#内置键位)
- [如何贡献](#如何贡献)
- [使用许可](#使用许可)

## 安装

### 依赖

- macOS，且 [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2/releases) 已运行。终端的 `PATH` 中须有 `hs2` 命令。
- [Node.js](https://nodejs.org/) 和 npm，用于安装和启动编辑器。

### 配置 Hammerspoon 2

1. 安装命令行工具，并查看 npm 包所在目录：

   ```sh
   npm install --global hs2-keymap
   printf '%s/hs2-keymap\n' "$(npm root --global)"
   ```

2. 在 Hammerspoon 2 控制台输入 `hs.appinfo.configDir` 查看配置目录。把 npm 包目录中的 `init.js` 和 `lib/` 复制进去，保留相对路径。**已有配置时先备份，再手动合并，不要覆盖现有的 `init.js`。** npm 安装不会修改 Hammerspoon 2 的配置。
3. 为 Hammerspoon 2 开启输入监控、辅助功能和事件发送权限，然后重新加载配置。首次配置可在文本框里试一下：按住 Caps Lock 再按 `H`，光标应向左移动。

## 使用说明

### 命令行

```sh
hs2-keymap
```

打开 [http://127.0.0.1:47329/](http://127.0.0.1:47329/)。编辑器只监听本机地址；在终端按 `Ctrl+C` 可停止服务，已生效的键位不受影响。

如果页面提示键盘监听不可用，检查 Hammerspoon 2 的权限，重新加载配置，再启动编辑器。

### 示例：仅在「文本编辑」中用 Caps Lock + U 左移光标

1. 在「触发组合」中选 **⇪ Caps**，再在页面键盘上选 **U**。
2. 在「应用（Bundle ID）」里填 `com.apple.TextEdit`；「动作」选 **发送按键**，发送键选左方向键（`←`）。
3. 点击 **暂存规则**，再点击 **保存并应用**。回到「文本编辑」，将光标放在文字后，按 Caps Lock + `U`，光标向左移动。在其他应用里不会执行这条规则。

应用栏留空就是全局规则。同一快捷键同时匹配全局规则和前台应用专属规则时，应用专属规则优先。除了发送按键，还可以输入文本、启动或切换应用、控制媒体、排列窗口、切换桌面或触发系统功能。

规则写入 Hammerspoon 2 配置目录下的 `keymap.json`，保存后立即生效。

## 内置键位

没有 `keymap.json`，或文件内容无效时，Hammerspoon 2 使用以下键位：

| 快捷键 | 发送按键 |
| --- | --- |
| Caps Lock + `H` / `J` / `K` / `L` | `←` / `↓` / `↑` / `→` |
| `⌘1` | `⌃⇧Tab` |
| `⌘2` | `⌃Tab` |

Caps Lock 不再切换大写锁定；没有匹配规则的 Caps Lock 组合按 Hyper（`⌘⌥⌃⇧`）处理。

## 如何贡献

有问题、发现故障或想提改动，可联系 [npm 包维护者](https://www.npmjs.com/~surfwei)。目前没有公开的 PR 提交入口。报告故障时，请附上 macOS 与 Hammerspoon 2 版本、触发键和复现步骤。

使用源码时，按[安装](#安装)一节复制或合并 `init.js` 和 `lib/`，然后重载 Hammerspoon 2。在源码目录运行映射测试或启动编辑器：

```sh
pnpm test
pnpm run web
```

## 使用许可

`UNLICENSED` — 本项目未声明使用许可。
