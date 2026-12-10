/** 普通键路由器和规则使用的修饰位。 */
const { createRouter, modifiers } = require('./keymap.js')
/** 非原地改写动作的执行入口。 */
const { execute } = require('./actions.js')
/** Hyper 监听入口及其使用的系统事件常量。 */
const { startHyper, eventTypes, flags, triggerCode } = require('./capslock.js')

/** 已校验并建立索引的键位规则表。 @typedef {import('./keymap.js').Table} Table */
/** 未命中自定义键位时使用的 Hyper 后备处理器。 @typedef {Parameters<Parameters<typeof startHyper>[0]>[1]} Hyper */
/** 左右物理键码、系统修饰标记与规则掩码位的对应关系。 */
const physicalModifiers = [
  [[55, 54], 'cmd', flags.cmd, flags.leftCmd, flags.rightCmd],
  [[58, 61], 'alt', flags.alt, flags.leftAlt, flags.rightAlt],
  [[59, 62], 'ctrl', flags.ctrl, flags.leftCtrl, flags.rightCtrl],
  [[56, 60], 'shift', flags.shift, flags.leftShift, flags.rightShift],
].map(([codes, name, flag, left, right]) => ({
  codes: /** @type {number[]} */ (codes), name: /** @type {string} */ (name), flag: /** @type {number} */ (flag),
  left: /** @type {number} */ (left), right: /** @type {number} */ (right),
  bit: modifiers.get(/** @type {string} */ (name)) ?? 0,
}))
/** 规则掩码中表示物理 Caps 按下的位。 */
const capsBit = modifiers.get('caps') ?? 0
/** 补发事件的位置标记；不用修饰位，以免 WindowServer 将标记带入后续输入。 */
const replayX = -4_000_000

/** 启动输入监听，将自定义映射与 Hyper 后备处理串联。 @param {Table} initial 初始规则表。 */
function startInput(initial) {
  /** 是否有应用专属规则，需要查询前台应用。 */
  let scoped = initial.rules.some(rule => rule.app)
  /** 尚未完成的合成 Unicode 输入次数。 */
  let typing = 0
  /** 按补发编号保存原始事件位置。 @type {Map<number, Record<string, number>>} */ const replayLocations = new Map()
  /** 清理未被监听器收到的补发标记。 @type {HSTimer|undefined} */ let expireReplays
  /** 补发事件的递增编号。 */
  let replayID = 0
  /** 停止监听后直接发送事件，不再留补发标记。 */
  let closing = false

  /** 标记并补发事件，使其再次进入监听器时不重复路由。 @param {HSEventTapEvent} event 待补发的事件。 */
  function repost(event) {
    if (closing) { event.post(); return }
    /** 本事件用于匹配原位置的编号。 */
    const id = ++replayID
    replayLocations.set(id, event.location)
    if (!expireReplays) expireReplays = hs.timer.doAfter(0.5, () => {
      replayLocations.clear()
      expireReplays = undefined
    })
    event.location = {x: replayX, y: id}
    event.post()
  }

  /**
   * 合成目标按键的一次按下和松开。
   * @param {number} key 目标键码。
   * @param {string[]} mods 目标修饰键。
   */
  function postKey(key, mods) {
    /** 按顺序发送按下和松开两个边沿。 */
    for (const down of [true, false]) {
      /** 当前边沿的合成键盘事件。 */
      const event = hs.eventtap.makeKeyEventWithCode(key, down, mods)
      if (event) repost(event)
    }
  }

  /** 供动作执行器使用的键盘和文本输出。 */
  const output = {
    /** 按目标键码和修饰键合成一次按键。 */
    key: postKey,
    /** 异步输入 Unicode 文本，并临时放行对应的键盘事件。 @param {string} text 待输入的文本。 */
    async text(text) {
      // 原生 Unicode 输入用虚拟键码 0。只在这次输入期间让这些按键直通。
      typing++
      try { await hs.eventtap.keyStrokesAsync(text) }
      finally { typing-- }
    },
  }
  /** 当前监听器提供的 Hyper 后备处理器。 @type {Hyper|null} */ let hyper = null
  /** 跟踪普通键按压并执行自定义映射。 @type {ReturnType<typeof createRouter<HSEventTapEvent>>} */
  const router = createRouter(initial, {
    /** 复制等待中的前缀事件，保留捕获时的 Hyper 状态。 @param {HSEventTapEvent} event 原事件。 */
    capture(event) {
      /** 专门留给补发的副本。 */
      const saved = event.duplicate()
      if (saved) hyper?.handle(saved)
      return saved
    },
    /** 补发保存的事件，跳过再次路由。 */
    replay: repost,
    /** 先应用 Hyper 后备行为，再按序补发当前事件。 @param {HSEventTapEvent} event 等待事件之后的当前事件。 */
    finish(event) {
      if (hyper?.handle(event)) repost(event)
    },
    /**
     * 原地改写键位事件，或将其他动作交给异步执行器。
     * @param {import('./keymap.js').Binding} binding 命中的规则。
     * @param {HSEventTapEvent} event 待处理的输入事件。
     * @param {'down'|'repeat'|'up'|'tap'} edge 触发阶段。
     * @returns {boolean} 是否放行原地改写的事件。
     */
    run(binding, event, edge) {
      /** 本次命中需要执行的动作。 */
      const { action } = binding
      if (action.kind === 'key' && edge !== 'tap' && action.key !== undefined) {
        event.keyCode = action.key
        event.flags = action.mods ?? []
        if (action.key >= 123 && action.key <= 126) event.rawFlags = (event.rawFlags | flags.fn | flags.numpad) >>> 0
        return true
      }
      if (edge !== 'up') {
        // 动作可调用 AX 或启动应用；不要在 macOS 输入回调里等待它们。
        hs.timer.doAfter(0, () => {
          Promise.resolve().then(() => execute(action, output)).catch(error => console.error('键位动作失败', String(error)))
        })
      }
      return false
    },
  })

  /**
   * 将系统物理修饰位与物理 Caps 状态转换为规则掩码。
   * @param {number} raw 系统原始修饰位。
   * @param {boolean} caps 物理 Caps 是否按下。
   */
  function maskFor(raw, caps) {
    /** 从 Caps 位开始累积物理修饰键。 */
    let mask = caps ? capsBit : 0
    /** 将每组系统修饰位换成规则使用的掩码位。 */
    for (const modifier of physicalModifiers) if (raw & modifier.flag) mask |= modifier.bit
    return mask
  }

  /** 只在存在应用专属规则时读取前台应用标识。 */
  function currentApp() { return scoped ? hs.application.frontmost()?.bundleID ?? '' : '' }

  /**
   * 依次识别补发事件、处理自定义映射和执行 Hyper 后备行为。
   * @param {HSEventTapEvent} event 本次监听到的输入事件。
   * @param {Hyper} fallback 未映射输入的后备处理器。
   */
  function route(event, fallback) {
    if (replayLocations.size) {
      /** 横坐标识别标记，纵坐标携带补发编号。 */
      const { x, y } = event.location
      /** 若是本监听器的补发事件，则恢复其原位置并直接放行。 */
      const location = x === replayX ? replayLocations.get(y) : undefined
      if (location) {
        replayLocations.delete(y)
        if (!replayLocations.size) {
          expireReplays?.stop()
          expireReplays = undefined
        }
        event.location = location
        return hs.eventtap.emit
      }
    }
    hyper = fallback
    if (event.code === eventTypes.keyDown || event.code === eventTypes.keyUp) {
      /** 当前键盘事件的边沿。 */
      const down = event.code === eventTypes.keyDown
      if (event.keyCode === triggerCode) {
        /** 仅在物理 Caps 状态变化时通知轻点处理。 */
        const previous = fallback.isHeld()
        /** Hyper 后备处理器对 Caps 事件的放行决定。 */
        const forward = fallback.handle(event)
        if (previous !== down) router.modifier('caps', down, maskFor(event.rawFlags, down), currentApp(), event)
        return forward
      }
      /** 规则匹配用物理修饰状态，不叠加 Hyper 合成的四个修饰位。 */
      const mask = maskFor(event.rawFlags, fallback.isHeld())
      if (typing && event.keyCode === 0 && (mask & ~capsBit) === 0 && (event.rawFlags & 0xffff) === 0) return hs.eventtap.emit
      /** null 表示路由未消费或改写，继续走 Hyper 后备。 */
      const result = router.handle(event.keyCode, down, mask, currentApp(), event)
      return result ?? fallback.handle(event)
    }
    if (event.code === eventTypes.flagsChanged) {
      // Hyper 自己发的修饰事件在重放标记检查处直通。
      /** 根据键码查出产生变化的物理修饰键组。 */
      const modifier = physicalModifiers.find(part => part.codes.includes(event.keyCode))
      if (modifier) {
        /** 系统报告的原始修饰位。 */
        const raw = event.rawFlags
        /** 当前事件对应的左侧或右侧专用标记。 */
        const side = event.keyCode === modifier.codes[0] ? modifier.left : modifier.right
        /** 有左右侧标记时，以侧别识别本键是否按下。 */
        const specific = raw & (modifier.left | modifier.right)
        /** 没有侧别标记时用组标记判断按下状态。 */
        const down = specific ? !!(raw & side) : !!(raw & modifier.flag)
        /** 组内仍有一侧按住时，不把另一侧的松开视为整组松开。 */
        const mask = maskFor(raw, fallback.isHeld())
        if (down || !(mask & modifier.bit)) router.modifier(modifier.name, down, mask, currentApp(), event)
      }
    } else if (event.code === eventTypes.leftMouseDown || event.code === eventTypes.rightMouseDown ||
        event.code === eventTypes.otherMouseDown) router.interrupt(currentApp)
    return fallback.handle(event)
  }

  /** 已启动的监听器句柄；未启动时为空。 */
  let tap = /** @type {ReturnType<typeof startHyper>} */ (null)
  /** 监听安装失败时提供给界面的原因。 */
  let startupError = ''
  try { tap = startHyper(route, repost) }
  catch (error) { startupError = `无法启用按键映射：${String(error)}` }
  return {
    /** 返回监听器状态提示；正常运行时返回空字符串。 */
    status() {
      if (tap?.active()) return ''
      if (startupError) return startupError
      if (tap) return '键盘监听已停止，请重新加载 Hammerspoon 2。'
      return '需要允许 Hammerspoon 2 的输入监控、辅助功能和事件发送权限，再重新加载。'
    },
    /** 更新规则表与前台应用查询策略。 @param {Table} next 新规则表。 */
    replace(next) {
      scoped = next.rules.some(rule => rule.app)
      router.replace(next)
    },
    /** 关闭监听、清除补发标记并释放 Hyper。 */
    stop() {
      closing = true
      expireReplays?.stop()
      replayLocations.clear()
      tap?.stop()
    },
  }
}

module.exports = { startInput }
