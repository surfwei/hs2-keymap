/** 断言行为、事件顺序和保存后的配置。 */
const assert = require('node:assert/strict')
/** 注册独立的 Node.js 测试用例。 */
const test = require('node:test')
/** 为测试中的配置版本生成真实的内容哈希。 */
const { createHash } = require('node:crypto')
/** 规则编译器、路由器和修饰键位掩码。 */
const { compile, createRouter, modifiers } = require('../lib/keymap.js')
/** 编译规则使用的实际动作目录。 */
const { actions } = require('../lib/actions.js')
/** 通过内存存储测试配置接口。 */
const { createStore, createHandler } = require('../lib/settings.js')
/** 用例覆盖的有效物理键码。 */
const known = new Set([0, 4, 18, 19, 37, 38, 40, 45, 48, 49, 123, 124, 125, 126])
/** Caps Lock 修饰位。 */
const caps = modifiers.get('caps')
/** Command 修饰位。 */
const cmd = modifiers.get('cmd')
/** 用于验证按键映射的方向键动作。 */
const jump = { kind: 'key', key: 125, mods: [] }
/** 用于区分按键发送与文本输入的动作。 */
const text = { kind: 'text', value: '测试' }

/**
 * 构造全局或应用专属的测试规则。
 * @param {(string|number)[]} held 组合中按住的键。
 * @param {number|null} key 触发键，轻点规则为 null。
 * @param {import('../lib/keymap.js').Action} action 匹配后执行的动作。
 * @param {string} app 应用标识，空串代表全局。
 */
function rule(held, key, action = jump, app = '') { return {held, key, app, action} }
/** 创建记录事件顺序的测试路由器。 @param {ReturnType<typeof rule>[]} rules 待编译的规则。 */
function input(rules) {
  /** 按实际发生顺序记录透传事件和执行动作。 */
  const seen = []
  /** 使用测试输入输出接口运行真实匹配逻辑。 */
  const router = createRouter(compile(rules, known, actions), {
    /** 复制被暂留的输入，避免测试事件随后被修改。 */
    capture: event => ({...event}),
    /** 将未匹配的暂留事件按原顺序补发。 */
    replay: event => seen.push(event.id),
    /** 记录路由结束后放行的事件。 */
    finish: event => seen.push(event.id),
    /** 记录命中的动作和阶段，并返回按键动作是否需要透传。 */
    run: (binding, event, edge) => { seen.push([binding.action.kind, event.id, edge]); return binding.action.kind === 'key' && edge !== 'tap' },
  })
  /**
   * 送入一次按下或松开事件，并记录未被路由器接管的事件。
   * @param {number} key 物理键码。
   * @param {boolean} down 是否按下。
   * @param {number} mask 当前修饰位。
   * @param {string} app 前台应用标识。
   */
  function send(key, down, mask = 0, app = '') {
    /** 用键码和方向标记这次事件。 */
    const id = `${key}${down ? '+' : '-'}`
    /** 路由结果为 null 时按原事件透传。 */
    const handled = router.handle(key, down, mask, app, {id})
    if (handled === null) seen.push(id)
    return handled
  }
  return {seen, send, router}
}

/** 普通触发键单独按下不丢字；遇到未映射组合时先补发该键。 */
test('ordinary prefix types once by itself, and flushes before unassigned input', () => {
  /** 只为一个普通键组合设置映射。 */
  const {seen, send} = input([rule([49], 38)])
  send(49, true); send(49, false)
  send(49, true); send(45, true); send(45, false); send(49, false)
  assert.deepEqual(seen, ['49+', '49-', '49+', '45+', '45-', '49-'])
})

/** 普通前缀进入连发后仍可匹配，并吞掉已命中的组合。 */
test('a held ordinary trigger still matches after key repeat starts, and consumes the whole chord', () => {
  /** 用同一前缀验证按下、重复和松开三个阶段。 */
  const {seen, send} = input([rule([49], 38)])
  send(49, true); send(49, true); send(49, true)
  send(38, true); send(49, false); send(38, true); send(38, false)
  assert.deepEqual(seen, [['key', '38+', 'down'], ['key', '38+', 'repeat'], ['key', '38-', 'up']])
})

/** 多键组合不依赖按下顺序，未匹配的输入保持原顺序。 */
test('multiple held keys combine freely, including a later Cmd; a miss restores key order', () => {
  /** 将后按下的 Command 纳入普通双键组合。 */
  const {seen, send} = input([rule([49, 'cmd', 45], 38)])
  send(45, true); send(49, true); send(38, true, cmd); send(38, false, cmd); send(49, false); send(45, false)
  send(49, true); send(45, true); send(45, false); send(49, false)
  assert.deepEqual(seen, [['key', '38+', 'down'], ['key', '38-', 'up'], '49+', '45+', '45-', '49-'])
})

/** 多键 Caps Lock 组合命中时不重复执行较短的组合。 */
test('multi-key Caps layer wins over its shorter normal-key mapping without firing both', () => {
  /** 让同一层的长、短规则竞争。 */
  const {seen, send} = input([rule(['caps'], 49, text), rule(['caps', 49], 38)])
  send(49, true, caps); send(38, true, caps); send(38, false, caps); send(49, false, caps)
  send(49, true, caps); send(49, false, caps)
  assert.deepEqual(seen, [['key', '38+', 'down'], ['key', '38-', 'up'], ['text', '49+', 'down'], ['text', '49-', 'up']])
})

/** 轻点只在松开时执行，参与组合后不再视为轻点。 */
test('tap executes on release; using the same key in a chord cancels its tap', () => {
  /** 同一普通键兼作轻点动作和组合前缀。 */
  const {seen, send} = input([rule([49], null, text), rule([49], 38)])
  send(49, true); assert.deepEqual(seen, [])
  send(49, false); send(49, true); send(38, true); send(38, false); send(49, false)
  assert.deepEqual(seen, [['text', '49+', 'tap'], ['key', '38+', 'down'], ['key', '38-', 'up']])
})

/** 应用专属规则优先；无专属规则时使用全局规则。 */
test('app-specific rule wins, otherwise global applies; unmatched Cmd shortcut passes through', () => {
  /** 同一快捷键在全局和指定应用中执行不同动作。 */
  const {seen, send} = input([rule(['cmd'], 38), rule(['cmd'], 38, text, 'org.webkit.Browser')])
  send(38, true, cmd, 'org.webkit.Browser'); send(38, false, cmd, 'org.webkit.Browser')
  send(38, true, cmd, 'com.apple.finder'); send(38, false, cmd, 'com.apple.finder')
  send(45, true, cmd, 'com.apple.finder'); send(45, false, cmd, 'com.apple.finder')
  assert.deepEqual(seen, [['text', '38+', 'down'], ['text', '38-', 'up'], ['key', '38+', 'down'], ['key', '38-', 'up'], '45+', '45-'])
})

/** 应用专属前缀不延迟其他应用中的普通文字输入。 */
test('app-only prefix does not delay ordinary typing in other apps', () => {
  /** 仅在浏览器有效的普通键组合。 */
  const {seen, send} = input([rule([49], 38, jump, 'org.webkit.Browser')])
  send(49, true, 0, 'com.apple.finder')
  assert.deepEqual(seen, ['49+'])
})

/** 应用新配置时，已按下的键继续按旧动作处理松开事件。 */
test('applying a new configuration does not change an already-pressed key release', () => {
  /** 先按旧规则按下，再更换同一键位的动作。 */
  const {seen, send, router} = input([rule(['caps'], 38)])
  send(38, true, caps)
  router.replace(compile([rule(['caps'], 38, text)], known, actions))
  send(38, false, caps); send(38, true, caps); send(38, false, caps)
  assert.deepEqual(seen, [['key', '38+', 'down'], ['key', '38-', 'up'], ['text', '38+', 'down'], ['text', '38-', 'up']])
})

/** 写入成功前不替换生效映射，并拒绝冲突或跨来源配置。 */
test('configuration endpoint rejects conflicts, stale revisions, cross-origin requests and failed writes without applying', () => {
  /** 模拟磁盘中已有的配置文件内容。 */
  let raw = null
  /** 是否模拟磁盘写入失败。 */
  let failWrite = false
  /** 提供配置读写测试所需的 Hammerspoon 哈希、目录和应用接口。 */
  global.hs = { hashing: {sha256: text => createHash('sha256').update(text).digest('hex')}, appinfo: {configDir: '/settings'},
    fs: {list: () => []}, application: {runningApplications: () => []} }
  /** 为配置接口提供的可用键位目录。 */
  const keys = Array.from(known, code => ({code, label: String(code)}))
  /** 从内存中读取配置文件。 */
  const read = () => raw
  /** 将配置写入内存，或模拟写入失败。 */
  const write = (_path, body) => { if (failWrite) return false; raw = body; return true }
  /** 被配置接口读写的存储实例。 */
  const store = createStore('/settings', read, write, keys)
  /** 当前实际生效的路由表。 */
  let active = store.table
  /** 模拟输入监听在配置生效时替换路由表。 */
  const callback = createHandler(store, keys, {status: () => '', replace: next => { active = next }})
  /** 请求前的路由表，用于确认失败不改变生效状态。 */
  const previous = active
  /** 原始版本，成功更新后不再有效。 */
  const revision = store.revision
  /** 本机配置页允许的来源。 */
  const origin = 'http://127.0.0.1:47329'
  /**
   * 提交配置并返回 HTTP 状态码。
   * @param {ReturnType<typeof rule>[]} rules 本次提交的规则。
   * @param {string} version 请求声明的配置版本。
   * @param {string} source 请求的来源。
   */
  function submit(rules, version = revision, source = origin) {
    return callback('POST', '/api/config', {host: '127.0.0.1:47329', origin: source, 'content-type': 'application/json'},
      JSON.stringify({rules, revision: version})).status
  }
  /** 用于冲突、版本和持久化检查的候选规则。 */
  const next = rule(['caps', 'cmd'], 38, text)
  assert.equal(submit([next, rule(['cmd', 'caps'], 38)]), 422)
  assert.equal(submit([next], 'stale'), 409)
  assert.equal(submit([next], revision, 'https://example.com'), 403)
  failWrite = true
  assert.equal(submit([next]), 500)
  assert.equal(active, previous)
  assert.equal(store.revision, revision)
  assert.equal(raw, null)
  failWrite = false
  assert.equal(submit([next]), 200)
  assert.deepEqual(active.rules, [next])
  assert.deepEqual(createStore('/settings', read, write, keys).table.rules, [next])
  assert.equal(submit([]), 409)
})
