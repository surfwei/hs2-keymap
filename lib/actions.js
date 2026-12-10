/** 窗口布局与桌面切换入口。 @type {typeof import("./window.js")} */
const { changeLayout, switchSpace } = require("./window.js")
/** 默认输出设备的音量调节入口。 @type {typeof import("./volume.js")} */
const { changeVolume } = require("./volume.js")
/** macOS 系统功能及快捷键入口。 */
const { changeBrightness, showApps, showCharacterViewer, startDictation, systemShortcut, toggleDoNotDisturb } = require('./system.js')

/** @typedef {{kind: string, key?: number, mods?: string[], value?: string}} Action 已经验证的按键映射动作。 */
/** @typedef {{key: (key: number, mods: string[]) => void, text: (value: string) => void | Promise<void>}} Output 合成按键和文本的输出接口。 */
/** @typedef {{label: string, group: string, parameter?: "key" | "app" | "text", repeat?: boolean}} ActionDetails 配置页使用的动作信息。 */
/** @typedef {ActionDetails & {kind: string}} ActionDescription 带动作标识的页面描述。 */
/** @typedef {ActionDetails & {run: (action: Action, output: Output) => void | Promise<void>}} ActionDefinition 包含执行回调的完整动作定义。 */

/** 按配置页显示顺序排列的动作注册项。 @type {Array<[string, ActionDefinition]>} */
const entries = [
  ["key", { label: "发送按键", group: "键盘", parameter: "key", repeat: true,
    /** 将配置中的键码和修饰键交给合成输出。 */
    run: (action, output) => output.key(/** @type {number} */ (action.key), action.mods ?? []),
  }],
  ["text", { label: "输入文本", group: "键盘", parameter: "text",
    /** 将配置中的文本交给合成输出。 */
    run: (action, output) => output.text(/** @type {string} */ (action.value)),
  }],
  ["app", { label: "启动或切换应用", group: "应用", parameter: "app",
    /** 按包标识符启动应用或将其切到前台。 */
    async run(action) {
      /** 用户选定的应用包标识符。 */
      const bundleID = /** @type {string} */ (action.value)
      if (!await hs.application.launchOrFocus(bundleID)) throw new Error(`无法启动或切换应用：${bundleID}`)
    },
  }],
  ["volumeUp", { label: "增大音量", group: "音量与媒体", repeat: true,
    /** 将音量提高五个百分点。 */
    run: () => changeVolume(5) }],
  ["volumeDown", { label: "降低音量", group: "音量与媒体", repeat: true,
    /** 将音量降低五个百分点。 */
    run: () => changeVolume(-5) }],
  ["mute", { label: "静音／取消静音", group: "音量与媒体",
    /** 发送系统静音键以切换静音状态。 */
    run: () => hs.eventtap.systemKeyStroke("MUTE") }],
  ["play", { label: "播放／暂停", group: "音量与媒体",
    /** 发送播放键以切换播放状态。 */
    run: () => hs.eventtap.systemKeyStroke("PLAY") }],
  ["nextTrack", { label: "下一曲", group: "音量与媒体",
    /** 向系统播放器发送下一曲按键。 */
    run: () => hs.eventtap.systemKeyStroke("NEXT") }],
  ["previousTrack", { label: "上一曲", group: "音量与媒体",
    /** 向系统播放器发送上一曲按键。 */
    run: () => hs.eventtap.systemKeyStroke("PREVIOUS") }],
  ["brightnessDown", { label: "降低屏幕亮度", group: "系统功能", repeat: true,
    /** 将主屏幕亮度下调一格。 */
    run: () => changeBrightness(-1) }],
  ["brightnessUp", { label: "提高屏幕亮度", group: "系统功能", repeat: true,
    /** 将主屏幕亮度上调一格。 */
    run: () => changeBrightness(1) }],
  ["missionControl", { label: "调度中心", group: "系统功能",
    /** 切换调度中心的可见状态。 */
    run: () => hs.screen.toggleMissionControl() }],
  ["spotlight", { label: "聚焦搜索", group: "系统功能",
    /** 发送系统配置的聚焦快捷键。 */
    run: (_, output) => systemShortcut(64, 'cmd', output.key) }],
  ["dictation", { label: "开始听写", group: "系统功能",
    /** 通过焦点应用的菜单开始听写。 */
    run: startDictation }],
  ["doNotDisturb", { label: "切换勿扰模式", group: "系统功能",
    /** 切换控制中心的系统勿扰模式。 */
    run: toggleDoNotDisturb }],
  ["keyboardBacklightDown", { label: "降低键盘背光", group: "系统功能", repeat: true,
    /** 发送降低键盘背光的系统键。 */
    run: () => hs.eventtap.systemKeyStroke("ILLUMINATION_DOWN") }],
  ["keyboardBacklightUp", { label: "提高键盘背光", group: "系统功能", repeat: true,
    /** 发送提高键盘背光的系统键。 */
    run: () => hs.eventtap.systemKeyStroke("ILLUMINATION_UP") }],
  ["launchpad", { label: "启动台／App", group: "系统功能",
    /** 根据系统版本打开「App」或启动台。 */
    run: showApps }],
  ["switchInputSource", { label: "切换输入法", group: "系统功能",
    /** 发送切回上一个输入源的系统快捷键。 */
    run: (_, output) => systemShortcut(60, 'ctrl', output.key) }],
  ["characterViewer", { label: "表情与符号", group: "系统功能",
    /** 打开字符检视器，必要时使用合成按键。 */
    run: (_, output) => showCharacterViewer(output.key) }],
  ["lockScreen", { label: "锁定屏幕", group: "系统功能",
    /** 锁定当前用户的屏幕。 */
    run: () => hs.power.lockScreen() }],
  ["maximize", { label: "铺满窗口", group: "窗口与桌面",
    /** 铺满焦点窗口所在屏幕的可用区域。 */
    run: () => changeLayout("maximize") }],
  ["restore", { label: "恢复窗口原大小", group: "窗口与桌面",
    /** 恢复焦点窗口保存的位置和尺寸。 */
    run: () => changeLayout("restore") }],
  ["left", { label: "窗口靠左半屏", group: "窗口与桌面",
    /** 将焦点窗口移到屏幕左半边。 */
    run: () => changeLayout("left") }],
  ["right", { label: "窗口靠右半屏", group: "窗口与桌面",
    /** 将焦点窗口移到屏幕右半边。 */
    run: () => changeLayout("right") }],
  ["fullscreen", { label: "进入原生全屏", group: "窗口与桌面",
    /** 让焦点窗口进入独立的原生全屏空间。 */
    run: () => changeLayout("fullscreen") }],
  ["nextSpace", { label: "切换至下一个桌面", group: "窗口与桌面",
    /** 按系统顺序切换到同屏幕的下一个桌面。 */
    run: switchSpace }],
]

/** 以动作标识查找执行定义的索引。 */
const definitions = new Map(entries)

/** 配置页使用的动作清单。 @type {ActionDescription[]} */
const actions = Array.from(definitions, /** 投影时排除执行回调。 */ ([kind, { run, ...details }]) => ({ kind, ...details }))

/**
 * 执行已验证的动作；异步错误交由键盘适配器处理。
 * @param {Action} action 要执行的按键映射动作。
 * @param {Output} output 按键与文本的合成输出接口。
 * @returns {void | Promise<void>} 异步动作返回完成承诺。
 */
function execute(action, output) {
  /** 该动作标识对应的注册项。 */
  const definition = definitions.get(action.kind)
  if (!definition) throw new Error(`未知动作：${action.kind}`)
  return definition.run(action, output)
}

module.exports = { actions, execute }
