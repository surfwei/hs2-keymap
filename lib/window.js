/** @typedef {"maximize" | "restore" | "fullscreen" | "left" | "right"} WindowLayout 窗口布局名称。 */

/**
 * @typedef {object} LayoutState 键盘布局操作为单个窗口保留的状态。
 * @property {number} id 系统窗口 ID。
 * @property {number} pid 窗口所属进程。
 * @property {HSAXElement} element 用来区分借用同一系统 ID 的不同窗口。
 * @property {WindowLayout} requested 全屏过渡期间最新的布局意图。
 * @property {HSRect | null} original 第一次非全屏布局前的窗口位置和尺寸。
 * @property {Promise<void> | undefined} transition 正在进行的全屏过渡。
 * @property {(() => void) | undefined} unwatch 移除关闭监听。
 */

/** 正在过渡或仍保留原始位置的窗口布局状态。 @type {Set<LayoutState>} */
const windowLayouts = new Set()

/**
 * 清除窗口的布局状态并撤销关闭监听。
 * @param {LayoutState} state 要清除的窗口记录。
 */
function forgetLayout(state) {
  if (windowLayouts.delete(state)) state.unwatch?.()
}

/**
 * 开始跟踪一个窗口，关闭后自动删除记录。
 * @param {HSWindow} win 要跟踪的窗口。
 * @param {HSAXElement} element 用于确认窗口身份的辅助功能元素。
 * @param {WindowLayout} requested 首次请求的布局。
 * @returns {LayoutState} 新建的窗口布局记录。
 */
function trackLayout(win, element, requested) {
  /** 当前窗口的初始布局记录。 @type {LayoutState} */
  const state = { id: win.id, pid: win.pid, element, requested, original: null, transition: undefined, unwatch: undefined }
  windowLayouts.add(state)

  /** 辅助功能窗口销毁通知类型。 */
  const destroyed = hs.ax.notificationTypes.uIElementDestroyed
  /** 窗口销毁时清除布局记录。 */
  const onDestroy = () => { windowLayouts.delete(state) }
  try {
    hs.ax.on(element, destroyed, onDestroy)
    /** 用注册时相同的监听器解除订阅。 */
    state.unwatch = () => hs.ax.off(element, destroyed, onDestroy)
  } catch (error) {
    // 不支持关闭通知的窗口仍通过 AX 对象匹配，不会把位置套到复用 ID 的窗口。
    console.warn("无法监听窗口关闭", error)
  }
  return state
}

/**
 * 在非全屏窗口上应用位置和尺寸，必要时保存或恢复原始区域。
 * @param {HSWindow} win 要调整的窗口。
 * @param {LayoutState} state 保存最新布局及原始位置的记录。
 */
function applyFrame(win, state) {
  /** 当前应执行的窗口布局。 */
  const layout = state.requested
  if (layout === "fullscreen") return
  if (layout === "restore") {
    if (!state.original) return
    if (!win.frame?.equals(state.original) && !win.moveAndResize(state.original)) {
      throw new Error("窗口拒绝恢复位置和大小")
    }
    state.original = null
    return
  }

  /** 窗口所在屏幕的可用区域。 */
  const frame = win.screen?.frame
  /** 调整前的窗口区域，首次调整时用于恢复。 */
  const current = win.frame
  if (!frame || !current) throw new Error("无法读取窗口或屏幕区域")

  /** 铺满屏幕或靠左／靠右半屏的目标区域。 */
  const target = layout === "maximize"
    ? frame
    : new HSRect(frame.x + (layout === "right" ? frame.w / 2 : 0), frame.y, frame.w / 2, frame.h)
  if (!current.equals(target) && !win.moveAndResize(target)) {
    throw new Error("窗口拒绝调整位置和大小")
  }
  state.original ??= current
}

/**
 * 等待 AX 全屏标记及窗口所属空间完成切换。
 * @param {HSWindow} win 要切换全屏状态的窗口。
 * @param {LayoutState} state 用于检查窗口是否仍存活的布局记录。
 * @param {boolean} fullscreen 目标是否为原生全屏。
 * @returns {Promise<void>} 全屏状态及所属空间就绪后兑现，失败时拒绝。
 */
function waitForFullscreen(win, state, fullscreen) {
  /** 系统拒绝切换或切换超时的错误说明。 */
  const failure = fullscreen ? "无法进入原生全屏" : "无法退出原生全屏"
  return new Promise(/** 触发全屏切换并等待系统完成。 */ (resolve, reject) => {
    if (win.isFullscreen !== fullscreen && !win.toggleFullscreen()) {
      reject(new Error(failure))
      return
    }

    /** 全屏过渡的等待上限，以绝对时间表示。 */
    const deadline = hs.timer.absoluteTime() + 2e9
    /** 轮询全屏状态及空间归属的计时器。 */
    const timer = hs.timer.doEvery(0.1, /** 在窗口关闭、切换完成或超时时停止轮询。 */ () => {
      if (!windowLayouts.has(state)) {
        timer.stop()
        reject(new Error("全屏切换期间窗口已关闭"))
        return
      }
      if (win.isFullscreen === fullscreen) {
        /** 窗口目前所属的空间。 */
        const spaces = win.spaces
        if (!spaces.length || spaces.some(/** 检查是否已归入全屏空间。 */ space => space.type === "fullscreen") === fullscreen) {
          timer.stop()
          resolve()
          return
        }
      }
      if (hs.timer.absoluteTime() >= deadline) {
        timer.stop()
        reject(new Error(failure))
      }
    })
  })
}

/**
 * 串行完成全屏切换，再执行最新的布局，不让较早的计时器覆盖它。
 * @param {HSWindow} win 正在切换全屏状态的窗口。
 * @param {LayoutState} state 持有最新请求和进行中承诺的布局记录。
 * @returns {Promise<void>} 最新布局生效后兑现，失败时拒绝。
 */
async function applyAfterFullscreen(win, state) {
  try {
    for (;;) {
      /** 本轮要等待的全屏状态；过渡期间可能收到新请求。 */
      const fullscreen = state.requested === "fullscreen"
      await waitForFullscreen(win, state, fullscreen)
      if ((state.requested === "fullscreen") !== fullscreen) continue
      applyFrame(win, state)
      return
    }
  } finally {
    state.transition = undefined
    if (!state.original) forgetLayout(state)
  }
}

/**
 * 调整焦点窗口的位置和大小，或进入独立的原生全屏模式。
 * @param {WindowLayout} layout 要应用的窗口布局。
 * @returns {void | Promise<void>} 需要等待全屏过渡时返回完成承诺。
 */
function changeLayout(layout) {
  /** 当前接收键盘输入的窗口。 */
  const win = hs.window.focusedWindow()
  if (!win) return

  /** 用窗口及进程 ID 初筛已有布局记录。 */
  const { id, pid } = win
  /** 用辅助功能身份区分复用同一 ID 的窗口。 */
  const element = win.axElement()
  /** 与当前窗口身份匹配的布局记录。 @type {LayoutState | undefined} */
  let state
  /** ID 与 AX 身份都匹配才能复用记录。 */
  for (const candidate of windowLayouts) {
    if (candidate.id === id && candidate.pid === pid && candidate.element.isEqualToElement(element)) {
      state = candidate
      break
    }
  }
  if (state?.transition) {
    state.requested = layout
    return state.transition
  }

  /** 系统当前报告的原生全屏状态。 */
  const fullscreen = win.isFullscreen
  if ((layout === "fullscreen" && fullscreen) || (layout === "restore" && !fullscreen && !state)) return

  state ??= trackLayout(win, element, layout)
  state.requested = layout
  if (fullscreen !== (layout === "fullscreen")) {
    state.transition = applyAfterFullscreen(win, state)
    return state.transition
  }

  try {
    applyFrame(win, state)
  } finally {
    if (!state.original) forgetLayout(state)
  }
}

/**
 * 切到同一屏幕在调度中心排序中的下一个桌面，末尾回到首个。
 * @returns {Promise<void>} 切换完成时通知；系统无法切换时拒绝。
 */
async function switchSpace() {
  /** 键盘焦点所在的桌面。 @type {HSSpace | null} */
  const current = hs.screen.focusedSpace()
  if (!current?.screen) return

  /** 当前显示器上的 Spaces，保持系统排序。 @type {HSSpace[]} */
  const spaces = current.screen.spaces

  /** 用于和系统排序中的桥接对象匹配的 Space ID。 @type {number | null} */
  const currentID = current.id

  /**
   * 匹配 Space ID；同一桌面的不同桥接对象不能用引用相等判断。
   * @param {HSSpace} space 待检查的桌面。
   * @returns {boolean}
   */
  function isCurrent(space) {
    return space.id === currentID
  }

  /** 当前桌面在屏幕内的下标。 @type {number} */
  const index = spaces.findIndex(isCurrent)
  if (index < 0) return

  /** 目标桌面下标，支持环绕。 @type {number} */
  const next = (index + 1) % spaces.length
  await spaces[next].goto()
  hs.ui.alert(`切换至桌面: ${next + 1}`).duration(1).show()
}

module.exports = { changeLayout, switchSpace }
