import type { LocalPort } from '../player/slot'

// 部分浏览器会让不同 file: 页面共用一个存储区。用目录区分解压副本，键里不保存电脑路径。
// 64 位 FNV-1a 只给本地目录编号，不用于身份校验。忽略查询串、锚点和入口文件名。
export function portableFiles(href: string) {
  const folder = new URL('.', href)
  // 盘符路径按 Windows 常规大小写规则合并。其他文件系统保留自己的大小写。
  const path = decodeURIComponent(folder.pathname)
  const scope = folder.host + (/^\/[A-Za-z]:\//.test(path) ? path.toLowerCase() : path)
  let id = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(scope))
    id = BigInt.asUintN(64, (id ^ BigInt(byte)) * 0x100000001b3n)
  const prefix = `portable.${id.toString(16).padStart(16, '0')}.`
  const port: LocalPort = {
    *keys() {
      for (const key of Object.keys(localStorage))
        if (key.startsWith(prefix)) yield key.slice(prefix.length)
    },
    getItem: (key) => localStorage.getItem(prefix + key),
    setItem: (key, value) => localStorage.setItem(prefix + key, value),
    removeItem: (key) => localStorage.removeItem(prefix + key),
  }
  // 清空整个存储区时 key 为 null。其他目录的通知不触发本局刷新。
  function change({ key }: Pick<StorageEvent, 'key'>) {
    if (key === null) return { key: null }
    return { key: key.startsWith(prefix) ? key.slice(prefix.length) : undefined }
  }
  return { port, change }
}
