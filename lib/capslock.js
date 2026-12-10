/** Caps Lock 和 F13 的 USB HID 用法码。 @type {{src: number, dst: number}} */
const capsUsage = { src: 0x700000039, dst: 0x700000068 }

/** macOS 左、右 Shift 虚拟键码。 @type {Set<number>} */
const shiftKeys = new Set([56, 60])

/** 系统用于键盘和鼠标事件的类别。 @type {Record<string, number>} */
const eventTypes = hs.eventtap.eventTypes
/** 系统用于事件的通用和左右侧修饰键标记。 @type {Record<string, number>} */
const flags = hs.eventtap.modifierFlags
/** F13 用来提供物理 Caps 的按下、松开，而不是用作快捷键的修饰键。 @type {number} */
const triggerCode = hs.keycodes.map.f13
/** Hyper 的四个系统修饰键。 @type {number} */
const hyperMask = flags.cmd | flags.shift | flags.alt | flags.ctrl
/** 四个要合成的左侧修饰键：虚拟键码、通用标记、左侧标记。 @type {Array<[number, number, number]>} */
const hyperKeys = [
  [56, flags.shift, flags.leftShift], [59, flags.ctrl, flags.leftCtrl],
  [58, flags.alt, flags.leftAlt], [55, flags.cmd, flags.leftCmd],
]

/** 发送 Hyper 修饰位变化的回调。
 * @callback PublishModifiers
 * @param {boolean} pressed Hyper 是否按下。
 * @param {number} physical 当前物理事件的原始修饰位。
 * @returns {void} 只发送状态变化，不返回值。
 */

/**
 * 在键盘驱动层开启或撤销 Caps Lock → F13 映射，不写键盘固件。
 * @param {boolean} enabled 是否启用映射。
 * @returns {void}
 */
function setCapsMapping(enabled) {
  /** 写给 hidutil 的映射属性。 @type {Array<{HIDKeyboardModifierMappingSrc: number, HIDKeyboardModifierMappingDst: number}>} */
  const mapping = enabled ? [{
    HIDKeyboardModifierMappingSrc: capsUsage.src,
    HIDKeyboardModifierMappingDst: capsUsage.dst,
  }] : []
  /** 关闭配置前需要等待完成的系统任务。 @type {HSTask} */
  const task = hs.task.create("/usr/bin/hidutil", [
    "property", "--set", JSON.stringify({ UserKeyMapping: mapping }),
  ]).start()
  if (!task.blockUntilExit(2) || task.terminationStatus !== 0) {
    throw new Error("Could not update the Caps Lock → F13 mapping")
  }
}

/**
 * 将四个标记加入事件；已有物理修饰键时保留其实际左右侧。
 * @param {number} raw 事件原始修饰位。
 * @returns {number} 带 Hyper 的修饰位。
 */
function withHyper(raw) {
  /** 累积的事件标记。 @type {number} */
  let result = raw | hyperMask
  /** 仅为没有物理按下的修饰键补充左侧标记。 */
  for (const /** @type {[number, number, number]} */ modifier of hyperKeys) {
    if (!(raw & modifier[1])) result |= modifier[2]
  }
  return result >>> 0
}

/**
 * 按顺序发送合成修饰键的按下或松开，跳过仍由物理键提供的修饰位。
 * @param {boolean} pressed 是否按下 Hyper。
 * @param {number} physical 当前事件的物理修饰位。
 * @param {(event:HSEventTapEvent)=>void} post 合成事件的发送函数。
 */
function publishModifiers(pressed, physical, post) {
  /** 随每个 flagsChanged 事件更新的修饰位。 @type {number} */
  let current = pressed ? physical : withHyper(physical)
  /** 每个事件仅改变当前修饰键，并继承此前累积的状态。 */
  for (const /** @type {[number, number, number]} */ modifier of hyperKeys) {
    /** 当前修饰键的键码和标记。 @type {[number, number, number]} */
    const [keyCode, group, side] = modifier
    if (physical & group) continue
    current = pressed ? current | group | side : current & ~(group | side)
    /** 原生 flagsChanged 事件，不产生可打印字符。 @type {HSEventTapEvent | null} */
    const event = hs.eventtap.makeKeyEventWithCode(keyCode, pressed, [])
    if (!event) continue
    event.rawFlags = current >>> 0
    post(event)
  }
}

/**
 * 构造 Caps 的 Hyper 后备行为。自定义键位先于此处理。
 * @param {PublishModifiers} publish 发送修饰键状态变化的函数。
 * @returns {{handle: (event: HSEventTapEvent) => boolean, isHeld: () => boolean, reset: () => void}}
 */
function createHyperHandler(publish) {
  /** 物理 Caps 是否仍然按下。 @type {boolean} */
  let held = false

  /** 返回当前 Hyper 是否按下。 @returns {boolean} */
  function isHeld() { return held }

  /** 停止监听前释放合成修饰键，保留仍由物理按键按住的修饰键。 @returns {void} */
  function reset() {
    if (!held) return
    held = false
    /** 只在退出过程中读取物理状态。 @type {number} */
    const physical = hs.eventtap.currentModifiers().reduce(collectFlag, 0)
    publish(false, physical)
  }

  /**
   * 汇总当前修饰键的标记。
   * @param {number} raw 已汇总的标记。
   * @param {string} name 待读取的修饰键名。
   * @returns {number} 加入该修饰键后的掩码。
   */
  function collectFlag(raw, name) { return raw | (flags[name] ?? 0) }

  /**
   * 拦截 Caps，给未被映射的输入附加四个修饰键。
   * @param {HSEventTapEvent} event 待处理的事件。
   * @returns {boolean} 为真时传给系统，为假时拦截。
   */
  function handle(event) {
    /** 事件类型代码。 @type {number} */
    const code = event.code
    if (code === eventTypes.keyDown || code === eventTypes.keyUp) {
      /** 此事件的物理或合成虚拟键码。 @type {number} */
      const key = event.keyCode
      /** 当前事件是否是按下，包括重复按下。 @type {boolean} */
      const down = code === eventTypes.keyDown
      if (key === triggerCode) {
        if (held !== down) {
          held = down
          publish(held, event.rawFlags & ~flags.fn)
        }
        return hs.eventtap.consume
      }
    }
    if (held) event.rawFlags = withHyper(event.rawFlags)
    return hs.eventtap.emit
  }

  return { handle, isHeld, reset }
}

/**
 * 安装单个输入监听器；由调用方在配置重载和退出时关闭。
 * @param {(event:HSEventTapEvent,hyper:ReturnType<typeof createHyperHandler>)=>boolean} route 处理输入并决定是否放行的路由函数。
 * @param {(event:HSEventTapEvent)=>void} post 发送合成修饰事件的函数。
 */
function startHyper(route, post) {
  // 没有输入监控时，macOS 仍可能创建事件监听器，但从掩码中剔除 keyDown/keyUp。
  if (!hs.permissions.checkInputMonitoring() || !hs.permissions.checkAccessibility() ||
      !hs.permissions.checkEventPosting()) return null

  /** 接管输入的状态机。 @type {ReturnType<typeof createHyperHandler>} */
  const hyper = createHyperHandler((pressed, physical) => publishModifiers(pressed, physical, post))
  /** 监听键盘、鼠标和滚动；事件经过同一个修饰位转换。 @type {HSEventTap | undefined} */
  const tap = hs.eventtap.addWatcher([
    eventTypes.keyDown, eventTypes.keyUp, eventTypes.flagsChanged, eventTypes.scrollWheel,
    eventTypes.leftMouseDown, eventTypes.leftMouseUp, eventTypes.leftMouseDragged,
    eventTypes.rightMouseDown, eventTypes.rightMouseUp, eventTypes.rightMouseDragged,
    eventTypes.otherMouseDown, eventTypes.otherMouseUp, eventTypes.otherMouseDragged,
  ], event => route(event, hyper))?.start()
  if (!tap?.isEnabled()) {
    if (tap) hs.eventtap.removeWatcher(tap)
    throw new Error("Could not start Hyper; check Hammerspoon 2 Accessibility permission")
  }
  try { setCapsMapping(true) }
  catch (error) { hs.eventtap.removeWatcher(tap); throw error }

  /** 释放可能按住的 Hyper 并还原系统映射。 @returns {void} */
  const stopHyper = () => {
    hs.eventtap.removeWatcher(tap)
    hyper.reset()
    setCapsMapping(false)
  }
  return {
    isHeld: hyper.isHeld,
    /** 查询系统事件监听器是否仍在运行。 */
    active: () => tap.isEnabled(),
    stop: stopHyper
  }
}

/**
 * 监听轻点 Shift 切换输入法，不让 Hyper 手势触发。
 * @param {(() => boolean) | null} isHyperHeld 查询 Hyper 是否按下；未启用时为 null。
 * @returns {void}
 */
function startShiftTap(isHyperHeld) {
  /** 尚未被组合键打断的 Shift 按下时刻，单位纳秒。 @type {number | null} */
  let shiftDownAt = null

  /**
   * 把小于 0.2 秒、没有组合其他按键的 Shift 手势转为 Ctrl+Space。
   * @param {HSEventTapEvent} event 监听到的按键或修饰键变化。
   * @returns {undefined} 只监听，不修改原始事件。
   */
  function watchShift(event) {
    if (isHyperHeld?.() || event.code !== eventTypes.flagsChanged || !shiftKeys.has(event.keyCode) ||
        (event.rawFlags & (flags.cmd | flags.alt | flags.ctrl))) {
      shiftDownAt = null
      return
    }
    if (event.flags.includes("shift")) {
      shiftDownAt ??= hs.timer.absoluteTime()
      return
    }
    /** 本次单独 Shift 手势的起始时间。 @type {number | null} */
    const started = shiftDownAt
    shiftDownAt = null
    if (started !== null && hs.timer.absoluteTime() - started < 2e8) {
      hs.eventtap.keyStroke(["ctrl"], "space")
    }
  }
  /** 不拦截原始键盘输入的监听器。 @type {HSEventTap | undefined} */
  const tap = hs.eventtap.addWatcher([eventTypes.flagsChanged, eventTypes.keyDown], watchShift, true)?.start()
  if (!tap?.isEnabled()) console.error("Could not watch Shift; check Hammerspoon 2 Accessibility permission")
}

module.exports = { startHyper, startShiftTap, triggerCode, eventTypes, flags }
