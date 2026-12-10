/**
 * 优先直接调节主屏幕亮度，不支持时发送系统亮度键。
 * @param {number} steps 有符号的亮度格数，每格为满亮度的十六分之一。
 */
function changeBrightness(steps) {
  /** 要调节的主显示器。 */
  const screen = hs.screen.main()
  /** 主屏幕当前亮度，范围为 0–1。 */
  const brightness = screen?.getBrightness()
  if (screen && brightness != null && screen.setBrightness(Math.min(1, Math.max(0, brightness + steps / 16)))) return
  hs.eventtap.systemKeyStroke(steps > 0 ? 'BRIGHTNESS_UP' : 'BRIGHTNESS_DOWN')
}

/**
 * 查找指定应用的辅助功能根元素。
 * @param {string} bundleID 应用的包标识符。
 */
function axApplication(bundleID) {
  /** 与包标识符匹配的运行中应用。 */
  const app = hs.application.matchingBundleID(bundleID)
  return app && hs.ax.applicationElement(app)
}

/**
 * 深度优先查找第一个匹配的辅助功能元素。
 * @param {HSAXElement | null} root 搜索起点，允许为空。
 * @param {(element: HSAXElement) => boolean} matches 判断元素是否匹配。
 * @returns {HSAXElement | null} 首个匹配元素，未找到时为 null。
 */
function findElement(root, matches) {
  if (!root || matches(root)) return root
  /** 依次搜索每个子树，找到后立即返回。 */
  for (const child of root.children()) {
    /** 当前子树中的首个匹配元素。 */
    const match = findElement(child, matches)
    if (match) return match
  }
  return null
}

/**
 * 按辅助功能标识符查找元素。
 * @param {HSAXElement | null} root 搜索起点，允许为空。
 * @param {string} id 目标元素的 AXIdentifier。
 */
function byID(root, id) {
  return findElement(root, /** 仅匹配指定标识符。 */ element => element.attributeValue('AXIdentifier') === id)
}

/**
 * 在当前菜单栏中按下启用的编辑命令。
 * @param {string} id 命令的辅助功能标识符。
 */
function pressEditCommand(id) {
  /** 当前菜单栏所属应用。 */
  const app = hs.application.menuBarOwner()
  /** 可搜索的辅助功能菜单栏。 */
  const bar = app && hs.ax.applicationElement(app)?.attributeValue('AXMenuBar')
  /** 逐一检查顶层菜单的命令列表。 */
  for (const item of /** @type {HSAXElement | null} */ (bar ?? null)?.children() ?? []) {
    /** 当前菜单中标识符匹配的命令。 */
    const command = item.childAtIndex(0)?.children().find(/** 按命令标识符匹配。 */ e => e.attributeValue('AXIdentifier') === id)
    if (command?.attributeValue('AXEnabled')) return command.performAction('AXPress')
  }
  return false
}

/** 从焦点应用的编辑菜单开始听写，不可用时提示系统设置。 */
function startDictation() {
  if (!pressEditCommand('startDictation:')) throw new Error('无法开始听写：请启用 macOS 听写，并将光标放在支持听写的文本框中。')
}

/**
 * 优先通过菜单打开字符检视器，菜单不可用时发送默认快捷键。
 * @param {import('./actions.js').Output['key']} send 合成按键的输出函数。
 */
function showCharacterViewer(send) {
  if (!pressEditCommand('orderFrontCharacterPalette:')) send(49, ['ctrl', 'cmd'])
}

/**
 * 读取并发送 macOS 当前配置的系统快捷键。
 * @param {64 | 60} id 聚焦搜索或上一个输入源的系统快捷键 ID。
 * @param {string} defaultModifier 没有保存偏好时，与空格搭配的默认修饰键。
 * @param {import('./actions.js').Output['key']} send 合成按键的输出函数。
 */
function systemShortcut(id, defaultModifier, send) {
  // 64 是聚焦搜索，60 是选择上一个输入源。没有写入偏好时使用 macOS 默认组合。
  /** 用户保存的系统快捷键偏好。 */
  const prefs = hs.plist.fromFile(`${hs.fs.homeDirectory()}/Library/Preferences/com.apple.symbolichotkeys.plist`)
  /** 对应系统动作的快捷键记录。 */
  const shortcut = prefs?.AppleSymbolicHotKeys?.[id]
  if (!shortcut) return send(49, [defaultModifier])
  /** 快捷键记录中的虚拟键码和修饰键位掩码。 */
  const [, code, mask] = shortcut.value?.parameters ?? []
  if (!shortcut.enabled || !Number.isInteger(code) || code < 0 || code >= 128 || !Number.isInteger(mask)) {
    throw new Error(`请在「系统设置 → 键盘 → 键盘快捷键」中启用${id === 64 ? '聚焦搜索' : '选择上一个输入源'}的快捷键。`)
  }
  /** 修饰键名称到系统标志位的映射。 */
  const flags = hs.eventtap.modifierFlags
  send(code, ['ctrl', 'alt', 'shift', 'cmd', 'fn'].filter(/** 仅发送偏好中启用的修饰键。 */ mod => mask & flags[mod]))
}

/** 打开新版「App」，未安装时使用旧版启动台。 */
async function showApps() {
  /** 新版「App」启动器的包标识符。 */
  const bundleID = 'com.apple.apps.launcher'
  if (!hs.application.pathForBundleID(bundleID)) return hs.screen.toggleLaunchpad()
  if (!await hs.application.launchOrFocus(bundleID)) throw new Error('无法打开「App」。')
}

/**
 * 在短时限内反复查找控制中心的目标状态。
 * @template T 查找成功时返回的结果类型。
 * @param {() => T | null} find 探测当前状态，尚未就绪时返回 null。
 * @param {string} description 等待失败时用于描述目标状态。
 */
async function waitForPanel(find, description) {
  /** 轮询截止的时间戳，单位为毫秒。 */
  const deadline = Date.now() + 1500
  do {
    /** 本次探测到的目标状态。 */
    const element = find()
    if (element !== null) return element
    await new Promise(resolve => hs.timer.doAfter(0.04, /** 暂停轮询，让控制中心更新界面。 */ () => { resolve(undefined) }))
  } while (Date.now() < deadline)
  throw new Error(`控制中心未${description}。`)
}

/** 控制中心进程的包标识符。 */
const controlCenter = 'com.apple.controlcenter'

/** 返回当前打开的控制中心辅助功能窗口。 */
function controlCenterWindow() {
  return axApplication(controlCenter)?.children().find(/** 仅接受窗口角色的子元素。 */ e => e.attributeValue('AXRole') === 'AXWindow') ?? null
}

/** 阻止重复动作在同一控制中心面板上交错执行。 */
let togglingFocus = false
/** 切换系统勿扰模式，并收起由本次操作打开的控制中心。 */
async function toggleDoNotDisturb() {
  if (togglingFocus) return
  togglingFocus = true
  /** 本次操作是否主动打开了控制中心。 */
  let opened = false
  /** 用于打开及收起控制中心的菜单栏元素。 */
  let menuItem = null
  try {
    /** 查找专注详情标题，或者可打开该详情的控件。 */
    const focusControl = () => {
      /** 当前控制中心窗口。 */
      const panel = controlCenterWindow()
      return byID(panel, 'focus-modes-header')
        ?? findElement(byID(panel, 'module-FocusModes'), /** 查找专注模块的复选框。 */ e => e.attributeValue('AXRole') === 'AXCheckBox')
    }
    if (!controlCenterWindow()) {
      /** 控制中心菜单栏入口的辅助功能标识符。 */
      const id = 'com.apple.menuextra.controlcenter'
      // 新版菜单栏由 MenuBarAgent 托管，旧版由控制中心本身托管。
      menuItem = byID(axApplication('com.apple.MenuBarAgent')?.attributeValue('AXExtrasMenuBar') ?? null, id)
        ?? byID(axApplication(controlCenter)?.attributeValue('AXExtrasMenuBar') ?? null, id)
      if (!menuItem) throw new Error('菜单栏未显示控制中心。')
      menuItem.performAction('AXPress')
      opened = true
    }
    /** 加载完成的专注模式控件。 */
    const focus = await waitForPanel(focusControl, '显示专注模式')
    if (focus.attributeValue('AXIdentifier') !== 'focus-modes-header') {
      /** 专注模式控件提供的命名详情动作。 */
      const showDetails = focus.actionNames().find(/** 匹配可打开详情的命名动作。 */ name => name.startsWith('Name:'))
      if (!showDetails) throw new Error('控制中心未显示专注模式详情。')
      focus.performAction(showDetails)
    }
    // AX 未给各专注模式提供标识；按系统名称匹配，不切换用户自定义的模式。
    /** 已加载的系统勿扰模式开关。 */
    const toggle = await waitForPanel(/** 在当前窗口中探测勿扰开关。 */ () => findElement(controlCenterWindow(),
      /** 同时检查控件角色和本地化名称。 */ e => e.attributeValue('AXRole') === 'AXCheckBox'
      && /^(Do Not Disturb|勿扰模式|勿擾模式)$/.test(e.attributeValue('AXDescription'))), '显示勿扰模式开关')
    toggle.performAction('AXPress')
  } finally {
    try {
      /** 仅为本次打开且仍可见的面板执行清理。 */
      const panel = opened ? controlCenterWindow() : null
      if (menuItem && panel) {
        /** 判断清理前是否已进入专注详情。 */
        const details = byID(panel, 'focus-modes-header')
        menuItem.performAction('AXPress')
        if (details) {
          // 从专注详情点击菜单栏可能返回主面板，而不是直接关闭。
          /** 退出详情后是否仍停留在控制中心主面板。 */
          const overview = await waitForPanel(/** 等待回到主面板或关闭，不把详情页视为完成。 */ () => {
            /** 退出详情后的当前控制中心窗口。 */
            const window = controlCenterWindow()
            return !window ? false : byID(window, 'module-FocusModes') ? true : null
          }, '退出专注模式详情')
          if (overview) menuItem.performAction('AXPress')
        }
      }
    } finally { togglingFocus = false }
  }
}

module.exports = { changeBrightness, showApps, showCharacterViewer, startDictation, systemShortcut, toggleDoNotDisturb }
