import { CAMP_KEY } from '../camp/store'

// 非安全来源没有 Web Locks。仅借用同一空仓的读写事务排队，游戏数据仍只有一份。
function queuedWrite(write: () => void) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('project10086.local-writes', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('camp')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction('camp', 'readwrite')
        const ready = tx.objectStore('camp').get(0)
        ready.onsuccess = () => {
          try {
            write()
            resolve()
          } catch (error) {
            reject(error)
          }
        }
        tx.onabort = () => reject(tx.error)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

/** 只在写入时持锁。持有期间重读、判重、同步提交，不等待网络或用户输入。 */
export async function writeCamp(write: () => void): Promise<void> {
  if (import.meta.env.MODE === 'guest') {
    write()
    return
  }
  if (navigator.locks) return navigator.locks.request(CAMP_KEY, write)
  return queuedWrite(write)
}
