/** 启动键盘监听并接管生效映射。 */
const { startInput } = require('./lib/keymap-input.js')
/** 提供配置存储、本机服务和可用键位目录。 */
const { createStore, startServer, supportedKeys } = require('./lib/settings.js')

hs.ipc.start()
/** 配置页和规则校验共用的可用键位。 */
const keys = supportedKeys()
/** 使用 Hammerspoon 文件接口读写生效配置。 */
const store = createStore(hs.appinfo.configDir, path => hs.fs.read(path), (path, data) => hs.fs.write(path, data), keys)
/** 当前键盘监听及其配置更新接口。 */
const input = startInput(store.table)
/** 当前本机配置页监听；未开启或停止后为空。 @type {HSSocket|undefined} */
let server
/** 关闭本机配置页监听并释放引用。 */
function destroyWebListener() {
  server?.destroy()
  server = undefined
}
Object.assign(globalThis, {
  /** @param {string} webRoot 独立 CLI 安装目录下的网页资源路径。 */
  startKeymapWeb(webRoot) {
    if (typeof webRoot !== 'string' || !webRoot.startsWith('/') || hs.fs.read(`${webRoot}/index.html`) == null) {
      return '找不到配置页资源，请更新并使用独立的 hs2-keymap 命令。'
    }
    if (server?.isListening) return '已开启：http://127.0.0.1:47329/'
    destroyWebListener()
    server = startServer(store, keys, input, webRoot)
    return '已请求开启：http://127.0.0.1:47329/'
  },
  /** 通过 IPC 关闭配置页，保留已经生效的键位。 */
  stopKeymapWeb() {
    destroyWebListener()
    return '配置服务已关闭，现有键位继续生效。'
  },
})
/** 退出或重新加载配置时停止网络和输入监听。 */
hs.onShutdown = () => {
  destroyWebListener()
  input.stop()
}
/** 键盘监听启动失败或权限不足时需要显示的说明。 */
const warning = input.status()
if (warning) console.error(warning)
