/** @typedef {{status:number,headers:Record<string,string>,body:string}} Response 待写入连接的 HTTP 响应。 */
/** @typedef {(method:string,path:string,headers:Record<string,string>,body:string)=>Response} Handler 处理完整 HTTP 请求的回调。 */

/** HTTP 请求头与正文之间的分隔符。 */
const endOfHeaders = '\r\n\r\n'
/** 支持的 HTTP 状态码及其标准原因短语。 */
const reason = new Map([[200, 'OK'], [400, 'Bad Request'], [403, 'Forbidden'], [404, 'Not Found'],
  [405, 'Method Not Allowed'], [409, 'Conflict'], [413, 'Payload Too Large'], [422, 'Unprocessable Content'],
  [500, 'Internal Server Error'], [503, 'Service Unavailable']])

/**
 * 解析请求行和头字段，拒绝不支持的正文传输方式。
 * @param {string} text 含结束分隔符的请求头文本。
 */
function parseHeaders(text) {
  if (!text.endsWith(endOfHeaders)) return null
  /** 将请求行和各头字段行分开处理。 */
  const [line, ...fields] = text.slice(0, -endOfHeaders.length).split('\r\n')
  /** 请求行匹配结果，含方法和请求目标。 */
  const request = /^([A-Z]+) (\/[^\s#]*) HTTP\/1\.[01]$/.exec(line)
  if (!request) return null
  /** 按小写名称索引且不含原型属性的请求头。 @type {Record<string,string>} */ const headers = Object.create(null)
  /** 逐行验证字段语法并拒绝重名字段。 */
  for (const field of fields) {
    /** 当前字段的名称与值的匹配结果。 */
    const match = /^([!#$%&'*+.^_`|~\w-]+):[ \t]*([^\r\n]*)$/.exec(field)
    if (!match) return null
    /** 用于检查重名并保存字段的规范化名称。 */
    const name = match[1].toLowerCase()
    if (name in headers) return null
    headers[name] = match[2].trimEnd()
  }
  /** 正文长度字段的原始文本。 */
  const rawLength = headers['content-length']
  if ('transfer-encoding' in headers || 'expect' in headers || (rawLength !== undefined && !/^\d+$/.test(rawLength))) return null
  return {method: request[1], path: request[2].split('?', 1)[0], headers, length: Number(rawLength ?? 0)}
}

/**
 * 写入响应状态行、头和正文，然后关闭连接。
 * @param {HSSocket} socket 客户端连接。
 * @param {Response} reply 要发送的响应。
 */
function send(socket, reply) {
  /** 正在组装的状态行和响应头。 */
  let head = `HTTP/1.1 ${reply.status} ${reason.get(reply.status)}\r\nConnection: close\r\n`
  /** 逐项追加响应头字段。 */
  for (const [name, value] of Object.entries(reply.headers)) head += `${name}: ${value}\r\n`
  socket.write(`${head}\r\n`).write(reply.body).disconnect()
}

/**
 * 发送空正文、不可缓存的拒绝响应。
 * @param {HSSocket} socket 客户端连接。
 * @param {number} status 拒绝请求的 HTTP 状态码。
 */
function reject(socket, status) { send(socket, {status, headers: {'Cache-Control': 'no-store'}, body: ''}) }

/**
 * 单请求连接，固定绑定 IPv4 回环。hs.httpserver 的 setInterface 在当前宿主未实际限制监听地址。
 * @param {number} port 服务监听端口。
 * @param {Handler} request 收到完整请求时调用的处理器。
 */
function listen(port, request) {
  /** 接收配置页连接的 IPv4 回环套接字。 */
  const server = hs.socket.create()
  server.setCallback(/** 记录监听错误，并为新接入的本机连接设置读取流程。 */ (event, socket, data) => {
    if (event === 'error' && socket.identifier === server.identifier) console.error('键位配置页监听失败：', data)
    if (event !== 'connection' || !data || typeof data === 'string' || !('readUntil' in data)) return
    /** 当前接入的客户端套接字。 */
    const peer = data
    if (peer.remoteHost !== '127.0.0.1') { peer.disconnect(); return }
    peer.readTimeout = 5
    /** 在读取正文时保留的已解析请求头。 @type {ReturnType<typeof parseHeaders>} */ let header = null
    peer.setCallback(/** 先读请求头，再按长度读正文；读齐后分发。 */ (event, socket, data, tag) => {
      if (event !== 'data' || !(data instanceof Uint8Array)) return
      if (tag !== 1 && data.length > 16 * 1024) { reject(socket, 413); return }
      /** 当前头部或正文数据的解码结果。 */
      const text = hs.socket.decodeText(data)
      if (text === null) { reject(socket, 400); return }
      if (tag !== 1) {
        header = parseHeaders(text)
        if (!header) { reject(socket, 400); return }
        if (header.length > 1024 * 1024) { reject(socket, 413); return }
        if (header.length) { socket.readBytes(header.length, 1); return }
      } else if (data.length !== header?.length) { reject(socket, 400); return }
      if (!header) return
      try { send(socket, request(header.method, header.path, header.headers, tag === 1 ? text : '')) }
      catch (error) { console.error('键位配置页请求失败：', String(error)); reject(socket, 500) }
    }).readUntil(endOfHeaders)
  }).listen(port, '127.0.0.1')
  return server
}

module.exports = { listen }
