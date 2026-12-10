/** 默认映射及其编译入口。 */
const { compile, defaults } = require('./keymap.js')
/** 配置页和映射编译器共用的动作清单。 */
const { actions } = require('./actions.js')
/** 仅监听回环地址的 HTTP 服务入口。 */
const { listen } = require('./loopback-http.js')

/** @typedef {import('./keymap.js').Table} Table 编译后的键位映射表。 */
/** 本机配置页监听端口。 */
const port = 47329
/** 请求 Host 必须匹配的回环地址和端口。 */
const authority = `127.0.0.1:${port}`
/** 配置页的唯一合法写入来源。 */
const url = `http://${authority}`
/** 可公开的静态资源路径及 MIME 类型。 */
const routes = new Map([
  ['/', ['index.html', 'text/html']], ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
])
/** 每个配置页响应附带的安全和缓存策略。 */
const securityHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
}

/**
 * 构造带安全响应头的 UTF-8 响应。
 * @param {string} body 响应正文。
 * @param {number} status HTTP 状态码。
 * @param {string} type 正文的 MIME 类型。
 */
function response(body, status, type) {
  return { status, body, headers: { ...securityHeaders, 'Content-Type': `${type}; charset=utf-8` } }
}

/**
 * 将数据序列化为 JSON 响应。
 * @param {unknown} data 要序列化的数据。
 * @param {number} [status] HTTP 状态码，默认 200。
 */
function json(data, status = 200) { return response(JSON.stringify(data), status, 'application/json') }

/** 覆盖需要使用固定标签的常用键码。 */
const fixed = new Map([
  [36, 'Return'], [48, 'Tab'], [49, 'Space'], [51, 'Delete'], [53, 'Esc'], [117, '⌦'],
  [123, '←'], [124, '→'], [125, '↓'], [126, '↑'],
])
/** 不作为普通按键列出的修饰键码。 */
const modifierCodes = new Set([54, 55, 56, 57, 58, 59, 60, 61, 62, 63])

/** 从系统键码生成配置页可选的按键清单。 */
function supportedKeys() {
  /** 按数字键码索引的系统键名。 */
  const keyNames = new Map(Object.entries(hs.keycodes.names).map(/** 将系统键名表的字符串下标转为数字键码。 */ ([code, label]) => [Number(code), label]))
  /** 用固定显示标签补充或覆盖系统键名。 */
  for (const [code, label] of fixed) keyNames.set(code, label)
  keyNames.delete(hs.keycodes.map.f13) // 物理 Caps Lock 的内部传输键码
  return Array.from(keyNames, /** 统一字符键和功能键的显示大小写。 */ ([code, label]) => ({code, label: label.length === 1 || /^f\d+$/.test(label) ? label.toUpperCase() : label}))
    .filter(/** 排除无效键码和修饰键。 */ ({code}) => Number.isInteger(code) && !modifierCodes.has(code))
}

/** 合并扫描到的应用与正在运行的普通应用，按名称排序。 */
function installedApps() {
  /** 以包标识符去重的应用名称。 @type {Map<string, string>} */ const entries = new Map()
  /** 扫描系统和用户的常见应用目录。 */
  for (const root of ['/Applications', '/System/Applications', '/System/Applications/Utilities', '/System/Library/CoreServices', '~/Applications']) {
    /** 只检查应用包，不递归进入普通目录。 */
    for (const entry of hs.fs.list(root) ?? []) {
      if (!entry.endsWith('.app')) continue
      /** 应用包的名称及标识符元数据。 */
      const info = hs.plist.fromFile(`${root}/${entry}/Contents/Info.plist`)
      if (typeof info?.CFBundleIdentifier === 'string') {
        entries.set(info.CFBundleIdentifier, info.CFBundleDisplayName || info.CFBundleName || entry.slice(0, -4))
      }
    }
  }
  /** 用运行中的应用补齐或更新名称。 */
  for (const app of hs.application.runningApplications()) {
    if (app.kind === 'standard' && app.bundleID && app.name) entries.set(app.bundleID, app.name)
  }
  return Array.from(entries, /** 投影为页面使用的应用记录。 */ ([id, name]) => ({id, name}))
    .sort(/** 按本地化应用名称排序。 */ (a, b) => a.name.localeCompare(b.name))
}

/**
 * 读取已生效的配置；应用通过先编译、再原子写盘、最后切换实现。
 * @param {string} root 配置根目录。
 * @param {(path:string)=>string|null} read 读取已保存的配置文本。
 * @param {(path:string,body:string)=>boolean} write 原子写入配置文本。
 * @param {{code:number,label:string}[]} keys 页面支持的按键清单。
 */
function createStore(root, read, write, keys) {
  /** 用户键位文件路径。 */
  const path = `${root}/keymap.json`
  /** 编译时接受的键码集合。 */
  const known = new Set(keys.map(/** 编译只需要键码，不依赖显示标签。 */ key => key.code))
  /** 已生效的映射表；读盘失败时保留默认表。 */
  let table = compile(defaults, known, actions)
  /** 持久配置读取失败时向页面展示的提示。 */
  let warning = ''
  /** 已保存的原始配置文本，不存在时为 null。 */
  const current = read(path)
  if (current !== null) {
    try { table = compile(JSON.parse(current), known, actions) }
    catch (error) { warning = `无法读取已保存的键位，已加载默认映射。${error instanceof Error ? error.message : ''}` }
  }
  /** 用于检测其他页面是否已写入的配置版本。 */
  let revision = digest(table)
  /**
   * 按规则正文计算稳定的配置版本。
   * @param {Table} next 要计算版本的映射表。
   */
  function digest(next) { return hs.hashing.sha256(JSON.stringify(next.rules)) }
  /**
   * 校验并编译新规则，暂不写盘也不切换配置。
   * @param {unknown} rules 页面提交的原始规则。
   */
  function prepare(rules) { return compile(rules, known, actions) }
  /**
   * 写盘成功后更新当前配置及其版本。
   * @param {Table} next 已编译的新映射表。
   */
  function commit(next) {
    /** 待写入映射对应的版本。 */
    const nextRevision = digest(next)
    if (!write(path, `${JSON.stringify(next.rules, null, 2)}\n`)) return false
    table = next
    revision = nextRevision
    warning = ''
    return true
  }
  return {
    /** 返回当前生效的映射表。 */
    get table() { return table },
    /** 返回用于冲突检测的版本。 */
    get revision() { return revision },
    /** 返回读盘失败时的提示。 */
    get warning() { return warning },
    prepare, commit
  }
}

/**
 * 只提供固定资源与同源写入，不接受来自其他网页的写操作。
 * @param {ReturnType<typeof createStore>} store 键位配置存储。
 * @param {{code:number,label:string}[]} keys 页面支持的按键清单。
 * @param {{status:()=>string, replace:(table:Table)=>void}} input 查询及切换键盘运行状态的接口。
 * @param {string} webRoot 配置页静态资源目录。
 */
function createHandler(store, keys, input, webRoot) {
  /** 汇总配置页渲染所需的规则、状态和选项。 */
  function state() {
    /** 键盘适配器未生效时的原因。 */
    const problem = input.status()
    return { rules: store.table.rules, revision: store.revision, active: !problem,
      warning: [problem, store.warning].filter(Boolean).join(' '), keys, actions, apps: installedApps() }
  }
  /** 校验访问来源，分发静态资源及配置读取和提交请求。 @type {import('./loopback-http.js').Handler} */
  const handle = (method, path, headers, body) => {
    if (headers.host !== authority) return json({error: '请用本机配置页地址访问。'}, 403)
    if (method === 'GET' && path === '/api/config') return json(state())
    if (method === 'GET') {
      /** 请求路径匹配的静态资源定义。 */
      const route = routes.get(path)
      /** 资源文件正文；不存在时返回未找到。 */
      const source = route && hs.fs.read(`${webRoot}/${route[0]}`)
      return route && source != null ? response(source, 200, route[1]) : json({error: '页面不存在。'}, 404)
    }
    if (method !== 'POST' || path !== '/api/config') return json({error: '不支持此请求。'}, 405)
    if (headers.origin !== url || !/^application\/json(?:\s*;|$)/i.test(headers['content-type'] ?? '')) {
      return json({error: '只允许配置页提交修改。'}, 403)
    }
    /** 阻止配置生效的键盘适配器问题。 */
    const problem = input.status()
    if (problem) return json({error: `${problem} 现有配置未改变。`}, 503)
    /** 通过版本校验后编译的新映射表。 @type {Table} */ let next
    try {
      /** 页面提交的当前版本及候选规则。 */
      const request = JSON.parse(body)
      if (request?.revision !== store.revision) return json({error: '配置已在其他页面修改，请刷新后重试。'}, 409)
      next = store.prepare(request.rules)
    } catch (error) {
      return json({error: error instanceof Error ? error.message : '配置格式不正确。'}, 422)
    }
    if (!store.commit(next)) return json({error: '无法保存到磁盘，现有配置未改变。'}, 500)
    input.replace(next)
    return json(state())
  }
  return handle
}

/** 在固定回环端口启动配置页服务。 @type {(...args:Parameters<typeof createHandler>)=>HSSocket} */
const startServer = (...args) => listen(port, createHandler(...args))

module.exports = { createHandler, createStore, startServer, supportedKeys }
