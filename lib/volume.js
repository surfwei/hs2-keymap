/** 跨快捷键调用复用的音量浮层。 @type {HSCanvas | undefined} */
let volumeCanvas

/** 负责隐藏最近一次音量提示的计时器。 @type {HSTimer | undefined} */
let hideVolume

/** 音量刻度的总段数。 */
const segmentCount = 16
/** 首段刻度在画布元素数组中的位置。 */
const meterStart = 4
/** 亮起刻度和耳机图标的颜色。 */
const lit = { white: 1, alpha: 0.76 }
/** 未亮起刻度的颜色。 */
const unlit = { white: 1, alpha: 0.23 }
/** 浮层中当前亮起的段数，用于只重绘变化的刻度。 */
let litSegments = 0

/**
 * 创建带耳机图标和音量刻度的非交互浮层。
 * @param {{x: number, y: number, w: number, h: number}} frame 浮层在屏幕上的位置与尺寸。
 */
function createVolumeHUD(frame) {
  /** 按背景、耳机图标、刻度排列的画布元素。 @type {HSCanvasElement[]} */
  const elements = [
    {
      type: "rectangle", fillColor: { white: 0.11, alpha: 0.84 },
      strokeColor: { white: 1, alpha: 0.18 }, strokeWidth: 1,
      roundedRectRadii: 31, frame: { x: 0.5, y: 0.5, w: frame.w - 1, h: frame.h - 1 },
    },
    {
      type: "segments", action: "stroke", strokeColor: lit, strokeWidth: 2,
      coordinates: [
        { x: 18, y: 34 },
        { x: 28, y: 22, c1x: 18, c1y: 27, c2x: 21, c2y: 22 },
        { x: 38, y: 34, c1x: 35, c1y: 22, c2x: 38, c2y: 27 },
      ],
    },
    { type: "rectangle", action: "fill", fillColor: lit, roundedRectRadii: 2, frame: { x: 17, y: 32, w: 5, h: 10 } },
    { type: "rectangle", action: "fill", fillColor: lit, roundedRectRadii: 2, frame: { x: 34, y: 32, w: 5, h: 10 } },
  ]
  /** 按从左到右的顺序添加每段刻度。 */
  for (let i = 0; i < segmentCount; i++) {
    elements.push({
      type: "rectangle", action: "fill", fillColor: unlit,
      frame: { x: 60 + i * 13, y: 30, w: 12, h: 4 },
    })
  }
  return hs.canvas.create(frame)
    .level("overlay").behavior("canJoinAllSpaces").ignoreMouseEvents(true)
    .appendElements(elements)
}

/** 自动隐藏浮层，以最后一次音量操作为准。 @returns {void} */
function hideVolumeHUD() {
  volumeCanvas?.hide()
  hideVolume = undefined
}

/**
 * 按百分点调节默认输出设备，显示限制在 0–100% 内的绝对音量。
 * @param {number} step 有符号的百分点变化量。
 * @returns {void}
 */
function changeVolume(step) {
  /** 当前默认音频输出；可能不可调节音量。 @type {HSAudioDevice | null} */
  const device = hs.audiodevice.defaultOutputDevice()
  if (!device) return

  /** Hammerspoon 2 用 0–1 表示的设备音量。 @type {number | null} */
  const previous = device.volume
  if (previous === null) return

  /** 用户看到的整数百分比。 @type {number} */
  const volume = Math.min(100, Math.max(0, Math.round(previous * 100) + step))
  device.volume = volume / 100

  /** 用于定位浮层的主屏幕区域。 */
  const screen = hs.screen.main()?.frame
  if (!screen) return

  /** 浮层宽度，单位为点。 */
  const w = 296
  /** 浮层高度，单位为点。 */
  const h = 64
  /** 靠右留边且不越过屏幕左缘的横坐标。 */
  const x = Math.max(screen.x, screen.x + screen.w - w - 32)
  /** 距屏幕上缘八点的纵坐标。 */
  const y = screen.y + 8
  if (volumeCanvas) volumeCanvas.setTopLeft({ x, y })
  else volumeCanvas = createVolumeHUD({ x, y, w, h })

  /** 根据当前百分比换算的新亮段数。 */
  const next = Math.round(volume * segmentCount / 100)
  /** 变化区间统一使用点亮或熄灭颜色。 */
  const color = next > litSegments ? lit : unlit
  /** 仅更新新旧段数之间的刻度。 */
  for (let i = Math.min(litSegments, next); i < Math.max(litSegments, next); i++) {
    volumeCanvas.setElementAttribute(meterStart + i, "fillColor", color)
  }
  litSegments = next
  volumeCanvas.show()
  hideVolume?.stop()
  hideVolume = hs.timer.doAfter(0.6, hideVolumeHUD)
}

module.exports = { changeVolume }
