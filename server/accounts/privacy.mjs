import { randomUUID } from 'node:crypto'
import { openDesk, transaction } from './database.mjs'
import { RequestError } from './http.mjs'

const kinds = ['access', 'correct', 'remove', 'other']

export function createPrivacy(db, accounts) {
  const select = db.prepare(`
    SELECT id, kind, created_at AS createdAt, answer FROM privacy_requests WHERE account_id = ?
  `)
  const remove = db.prepare('DELETE FROM privacy_requests WHERE account_id = ?')
  // 每个账号只有一个槽位。重复提交未处理的请求时，保留原始类别、编号和排队时间。
  const submit = db.prepare(`
    INSERT INTO privacy_requests(account_id, id, kind, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      id = excluded.id, kind = excluded.kind, created_at = excluded.created_at, answer = NULL
    WHERE privacy_requests.answer IS NOT NULL
  `)

  function current(id) {
    const row = select.get(id)
    if (!row) return { request: null }
    const { answer, ...request } = row
    return {
      request:
        answer === null ? { ...request, status: 'open' } : { ...request, status: 'answered', answer },
    }
  }

  return {
    read(digest, playerId) {
      return current(accounts.requireUser(digest, playerId).id)
    },
    submit(digest, playerId, kind) {
      if (kind !== 'cancel' && !kinds.includes(kind)) {
        throw new RequestError(400, 'invalid_kind', '请选择有效的隐私请求类别。')
      }
      return transaction(db, () => {
        const { id } = accounts.requireUser(digest, playerId)
        if (kind === 'cancel') remove.run(id)
        else submit.run(id, randomUUID(), kind, Date.now())
        return current(id)
      })
    },
  }
}

// 人工回复只读标准输入，禁止在命令参数或结果中出现回复内容。
async function readAnswer(input) {
  const buffer = Buffer.alloc(1024)
  let size = 0
  for await (const chunk of input) {
    if (size + chunk.length > buffer.length) throw new Error('请缩短回复')
    chunk.copy(buffer, size)
    size += chunk.length
    if (input.isTTY && chunk.includes(10)) break
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)).trim()
  if (
    !text ||
    [...text].length > 180 ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>@＠]|https?:\/\/|\p{Nd}{5,}/iu.test(text)
  ) {
    throw new Error('请使用不含联系方式的单行纯文本')
  }
  return text
}

/** 仅供获授权的本机进程调用。工单号不能作为用户端的身份凭据。 */
export async function privacyDesk(path, args, input = process.stdin, print = console.log) {
  const [action, id] = args
  const listing = action === 'list' && args.length === 1
  if (!listing && !(action === 'reply' && args.length === 2 && /^[0-9a-f-]{36}$/.test(id))) {
    throw new Error('请核对工单命令和编号')
  }
  // 等待人工输入时不占用数据库连接。
  const answer = listing ? undefined : await readAnswer(input)
  const db = openDesk(path, listing)
  try {
    if (listing) {
      const pending = db.prepare(`
        SELECT id, created_at, kind FROM privacy_requests WHERE answer IS NULL ORDER BY created_at, id
      `)
      for (const row of pending.iterate())
        print(`${row.id}\t${new Date(row.created_at).toISOString()}\t${row.kind}`)
    } else {
      const update = db.prepare('UPDATE privacy_requests SET answer = ? WHERE id = ? AND answer IS NULL')
      if (!update.run(answer, id).changes) throw new Error('请求不存在或已回复')
      print('回复已保存')
    }
  } finally {
    db.close()
  }
}
