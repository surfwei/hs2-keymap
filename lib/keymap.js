/** 映射命中后要执行的动作。 @typedef {{kind: string, key?: number, mods?: string[], value?: string}} Action */
/** 保存到配置中的单条键位规则。 @typedef {{held: (number|string)[], key: number|null, app: string, action: Action}} Rule */
/** 动作目录项，定义参数类型和重复行为。 @typedef {{kind: string, repeat?: boolean, parameter?: 'key'|'app'|'text'}} ActionSpec */
/** 已解析的触发条件及其动作。 @typedef {{keys: number[], mask: number, key: number|null, app: string, action: Action, repeat: boolean}} Binding */

/** 规则中的修饰键名称及其路由掩码位。 */
const modifiers = new Map([['caps', 1], ['cmd', 2], ['alt', 4], ['ctrl', 8], ['shift', 16]])
/** 应用标识允许的格式。 */
const bundleID = /^[\da-zA-Z][\da-zA-Z.-]{0,254}$/

/** 新配置预置的键位规则。 @type {Rule[]} */
const defaults = [
  ...[[4, 123], [38, 125], [40, 126], [37, 124]].map(([from, to]) => ({
    held: ['caps'], key: from, app: '', action: { kind: 'key', key: to, mods: [] },
  })),
  { held: ['cmd'], key: 18, app: '', action: { kind: 'key', key: 48, mods: ['ctrl', 'shift'] } },
  { held: ['cmd'], key: 19, app: '', action: { kind: 'key', key: 48, mods: ['ctrl'] } },
]

/**
 * 校验并索引整份配置。普通触发键按物理位置匹配，App 专属条目优先于全局。
 * @param {unknown} input 待校验的映射配置。
 * @param {Set<number>} keyCodes 支持的物理键码。
 * @param {ActionSpec[]} catalog 可配置的动作目录。
 */
function compile(input, keyCodes, catalog) {
  if (!Array.isArray(input) || input.length > 512) throw new Error('映射必须是列表，最多 512 条。')
  /** 按动作类型查询其目录定义。 */
  const specs = new Map(catalog.map(spec => [spec.kind, spec]))
  /** 按动作键索引的组合规则。 @type {Map<number, Binding[]>} */ const combos = new Map()
  /** 按普通前缀键索引的组合规则。 @type {Map<number, Binding[]>} */ const prefixes = new Map()
  /** 按轻点键索引的规则，兼容普通键码和修饰键名。 @type {Map<number|string, Binding[]>} */ const taps = new Map()
  /** 已占用的触发组合与应用范围。 */
  const signatures = new Set()
  /** 判断值是否是受支持的键码。 @param {unknown} key 待校验的值。 @returns {key is number} 是否是有效键码。 */
  const known = key => typeof key === 'number' && keyCodes.has(key)

  /** 规范化后用于保存和展示的规则。 @type {Rule[]} */
  const rules = input.map((row, index) => {
    /** 抛出带规则序号的校验错误。 @param {string} message 错误原因。 @returns {never} 始终抛出错误。 */
    const invalid = message => { throw new Error(`第 ${index + 1} 条映射：${message}`) }
    if (!row || !Array.isArray(row.held) || typeof row.app !== 'string') invalid('缺少触发组合或应用范围。')
    if (row.app && !bundleID.test(row.app)) invalid('应用标识格式不正确。')
    if (row.key === null ? row.held.length !== 1 : !known(row.key)) invalid('请选择有效的触发按键。')
    if (new Set(row.held).size !== row.held.length) invalid('触发键不能重复。')
    if (row.key !== null && row.held.includes(row.key)) invalid('触发组合不能包含动作键本身。')
    if (!row.action || !specs.has(row.action.kind)) invalid('请选择有效的动作。')
    /** 该动作声明的参数和重复策略。 */
    const spec = /** @type {ActionSpec} */ (specs.get(row.action.kind))
    /** 只保留已校验参数的动作。 @type {Action} */ const action = { kind: spec.kind }
    if (spec.parameter === 'key') {
      /** 要合成发送的目标键码与修饰键。 */
      const { key, mods } = row.action
      if (!known(key) || !Array.isArray(mods) || new Set(mods).size !== mods.length ||
          mods.some(mod => mod === 'caps' || !modifiers.has(mod))) invalid('要发送的快捷键无效。')
      action.key = key
      action.mods = mods.slice().sort()
    } else if (spec.parameter === 'app') {
      if (typeof row.action.value !== 'string' || !bundleID.test(row.action.value)) invalid('请输入有效的目标应用标识。')
      action.value = row.action.value
    } else if (spec.parameter === 'text') {
      if (typeof row.action.value !== 'string' || !row.action.value.length || row.action.value.length > 2000) {
        invalid('文本需要 1–2000 个字符。')
      }
      action.value = row.action.value
    }
    /** 当前规则的修饰键掩码。 */
    let mask = 0
    /** 当前规则需要按住的普通前缀键。 @type {number[]} */ const keys = []
    /** 把组合成员拆成普通键码和修饰位。 */
    for (const part of row.held) {
      if (known(part)) keys.push(part)
      else if (typeof part === 'string' && modifiers.has(part)) mask |= modifiers.get(part) ?? 0
      else invalid('触发组合包含不支持的键。')
    }
    keys.sort((a, b) => a - b)
    /** 按固定顺序排列的触发组合。 */
    const held = [...Array.from(modifiers).filter(([, bit]) => bit & mask).map(([name]) => name), ...keys]
    /** 主触发键；空值表示轻点。 */
    const key = /** @type {number|null} */ (row.key)
    /** 目标应用标识；空串表示全局。 */
    const app = /** @type {string} */ (row.app)
    /** 同范围内的去重键，无修饰单键按下和轻点共用键位。 */
    const signature = JSON.stringify([key === null && keys.length ? [] : held, key ?? keys[0] ?? null, app])
    if (signatures.has(signature)) invalid('这个组合在同一应用范围中已被使用。')
    signatures.add(signature)
    /** 可直接交给路由器匹配和执行的规则。 */
    const binding = { keys, mask, key, app, action, repeat: !!spec.repeat }
    if (key === null) add(taps, held[0], binding)
    else {
      add(combos, key, binding)
      /** 每个普通前缀键都可以定位这条组合。 */
      for (const part of keys) add(prefixes, part, binding)
    }
    return { held, key, app, action }
  })
  return { rules, combos, prefixes, taps }
}

/**
 * 将规则追加到指定索引项。
 * @template K
 * @param {Map<K, Binding[]>} index 目标索引。
 * @param {K} key 索引键。
 * @param {Binding} binding 要加入的规则。
 */
function add(index, key, binding) {
  /** 同一键位已有的候选规则。 */
  const existing = index.get(key)
  if (existing) existing.push(binding)
  else index.set(key, [binding])
}

/** 校验并建立索引后的规则表。 @typedef {ReturnType<typeof compile>} Table */
/** 单次按压的处理状态：直通、等待、已消费的前缀或已映射。
 * @template T
 * @typedef {{type:'pass'}|{type:'waiting',event:T,binding?:Binding}|{type:'prefix'}|{type:'mapped',binding:Binding}} Press
 */
/** 原样放行的按压状态。 */
const pass = /** @type {const} */ ({ type: 'pass' })
/** 已被组合消费的前缀按压状态。 */
const prefix = /** @type {const} */ ({ type: 'prefix' })

/**
 * 每次按下的选择一直保留到松开。未命中的普通触发键按原样补发。
 * @template T
 * @param {Table} table 初始规则表。
 * @param {{capture:(event:T)=>T|null,replay:(event:T)=>void,run:(binding:Binding,event:T,edge:'down'|'repeat'|'up'|'tap')=>boolean,finish:(event:T)=>void}} io 事件捕获、补发、动作执行及收尾接口。
 */
function createRouter(table, io) {
  /** 按物理键保存从按下到松开的路由决定。 @type {Map<number, Press<T>>} */ const presses = new Map()
  /** 尚待组合匹配的普通前缀键。 */
  const held = new Set(/** @type {number[]} */ ([]))
  /** 尚未被其他输入打断的修饰键轻点候选。 @type {{key:string,binding:Binding}|undefined} */ let modTap

  /** 替换规则表，取消修饰键轻点候选。 @param {Table} next 新规则表。 */
  function replace(next) { table = next; modTap = undefined }

  /**
   * 选出符合条件的规则，应用专属规则优先于全局规则。
   * @param {Binding[]} [list] 候选规则。
   * @param {string} [app] 当前前台应用。
   * @param {(binding:Binding)=>boolean} [eligible] 附加匹配条件。
   */
  function find(list, app, eligible) {
    /** 首条符合条件的全局规则。 @type {Binding|undefined} */ let fallback
    /** 按索引顺序匹配候选规则，专属规则命中即返回。 */
    if (list) for (const binding of list) {
      if ((binding.app && binding.app !== app) || (eligible && !eligible(binding))) continue
      if (binding.app) return binding
      fallback ??= binding
    }
    return fallback
  }

  /**
   * 精确匹配规则所需的修饰位和普通前缀键。
   * @param {Binding} binding 候选规则。
   * @param {number} mask 当前修饰位。
   */
  function matches(binding, mask) {
    return binding.mask === mask && binding.keys.length === held.size && binding.keys.every(key => held.has(key))
  }

  /**
   * 判断新键是否还能作为某个未完成组合的普通前缀。
   * @param {number} key 新按下的键码。
   * @param {number} mask 当前修饰位。
   * @param {string} app 当前前台应用。
   */
  function canHold(key, mask, app) {
    return find(table.prefixes.get(key), app, binding => {
      if ((binding.mask & mask) !== mask || binding.keys.length <= held.size) return false
      /** 已等待的前缀必须也属于候选组合。 */
      for (const part of held) if (!binding.keys.includes(part)) return false
      return true
    })
  }

  /**
   * 结束单个前缀键的等待，执行备用映射或补发原按下事件。
   * @param {number} key 待处理的前缀键码。
   * @param {string} app 当前前台应用。
   * @param {boolean} [allowTap] 是否允许执行轻点动作。
   */
  function flushKey(key, app, allowTap = false) {
    /** 等待中的按压及其捕获事件。 */
    const item = presses.get(key)
    if (item?.type !== 'waiting') return false
    held.delete(key)
    if (item.binding && (!item.binding.app || item.binding.app === app) && (item.binding.key !== null || allowTap)) {
      presses.set(key, {type: 'mapped', binding: item.binding})
      if (item.binding.key !== null && io.run(item.binding, item.event, 'down')) io.replay(item.event)
      else if (item.binding.key === null) io.run(item.binding, item.event, 'tap')
    } else {
      presses.set(key, pass)
      io.replay(item.event)
    }
    return true
  }

  /**
   * 按按下顺序处理未命中的普通前缀。
   * @param {string} app 当前前台应用。
   * @param {number} [tapKey] 允许按轻点处理的键码。
   */
  function flush(app, tapKey) {
    /** 是否处理过等待事件，决定后续事件是否也要补发以维持顺序。 */
    let replayed = false
    /** 按原顺序结算仍在等待的键。 */
    for (const key of held) if (flushKey(key, app, key === tapKey)) replayed = true
    return replayed
  }

  /**
   * 跟踪单独按下的修饰键，并在同一应用范围内松开时执行轻点。
   * @param {string} key 修饰键名称。
   * @param {boolean} down 是否按下。
   * @param {number} mask 当前修饰位。
   * @param {string} app 当前前台应用。
   * @param {T} event 原输入事件。
   */
  function modifier(key, down, mask, app, event) {
    if (down) {
      modTap = undefined
      /** 修饰键按下会使等待中的普通键失去轻点资格。 */
      for (const part of held) {
        /** 普通前缀的等待状态。 */
        const state = presses.get(part)
        if (state?.type === 'waiting' && state.binding?.key === null) state.binding = undefined
      }
      if (!presses.size && mask === modifiers.get(key)) {
        /** 唯一按下的修饰键对应的轻点候选。 */
        const binding = find(table.taps.get(key), app)
        if (binding) modTap = {key, binding}
      }
    } else if (modTap?.key === key) {
      /** 松开后只执行一次候选动作。 */
      const { binding } = modTap
      modTap = undefined
      if (!binding.app || binding.app === app) io.run(binding, event, 'tap')
    }
  }

  /** 打断轻点并结算等待中的普通前缀。 @param {()=>string} app 按需查询当前前台应用。 */
  function interrupt(app) {
    modTap = undefined
    if (held.size) flush(app())
  }

  /**
   * 路由普通键的按下、重复及松开事件。
   * @param {number} key 物理键码。
   * @param {boolean} down 是否按下（含重复）。
   * @param {number} mask 当前修饰位。
   * @param {string} app 当前前台应用。
   * @param {T} event 原输入事件。
   * @returns {boolean|null} null 交给 Hyper 后备处理，true 放行改写事件，false 消费事件。
   */
  function handle(key, down, mask, app, event) {
    /** 首次按下时保存的路由决定。 */
    const previous = presses.get(key)
    if (!down) {
      /** 松开前若结算了等待事件，松开也要按序补发。 */
      let replayed = false
      if (previous?.type === 'waiting') replayed = flush(app, held.size === 1 && mask === 0 ? key : undefined)
      /** 等待结算后的最终状态。 */
      const final = presses.get(key)
      presses.delete(key)
      held.delete(key)
      if (final?.type === 'prefix') return false
      if (final?.type === 'mapped') {
        if (final.binding.key === null) return false
        /** 键位动作可能将松开事件改写后放行。 */
        const forward = io.run(final.binding, event, 'up')
        if (forward && replayed) { io.replay(event); return false }
        return forward
      }
      if (replayed) { io.finish(event); return false }
      return null
    }

    modTap = undefined
    if (previous) {
      if (previous.type === 'pass') return null
      if (previous.type === 'prefix' || previous.type === 'waiting') return false
      if (previous.binding.repeat && (previous.binding.action.kind === 'key' ||
          ((!previous.binding.app || previous.binding.app === app) && matches(previous.binding, mask)))) {
        return io.run(previous.binding, event, 'repeat')
      }
      return false
    }

    /** 当前组合直接命中的规则。 */
    const direct = find(table.combos.get(key), app, binding => matches(binding, mask))
    /** 无修饰且没有等待前缀时的单键轻点候选。 */
    const tap = !mask && !held.size ? find(table.taps.get(key), app) : undefined
    if (canHold(key, mask, app) || tap) {
      /** 保存按下时的原事件供前缀未命中时补发。 */
      const captured = io.capture(event)
      if (captured !== null) {
        held.add(key)
        presses.set(key, {type: 'waiting', event: captured, binding: direct ?? tap})
        return false
      }
    }
    if (direct) {
      /** 命中的组合消费所有等待中的前缀。 */
      for (const part of held) presses.set(part, prefix)
      presses.set(key, {type: 'mapped', binding: direct})
      return io.run(direct, event, 'down')
    }
    /** 新键未命中时，先结算尚在等待的旧键。 */
    const replayed = flush(app)
    presses.set(key, pass)
    if (replayed) { io.finish(event); return false }
    return null
  }

  return {handle, modifier, interrupt, replace}
}

module.exports = { compile, createRouter, defaults, modifiers }
