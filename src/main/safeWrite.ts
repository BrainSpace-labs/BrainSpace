import { randomUUID } from 'node:crypto'
import { accessSync, closeSync, constants, existsSync, fchmodSync, fsyncSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const LOCKED = new Set(['EACCES', 'EBUSY', 'EPERM'])
const RENAME_ATTEMPTS = 8
const RENAME_WAIT_MS = 25

export function writeFileSafely(path: string, text: string, expected?: string): boolean {
  const file = realpathSync(path)
  accessSync(file, constants.W_OK)
  const { mode, birthtime } = statSync(file)
  const copy = join(dirname(file), `.${randomUUID()}.tmp`)
  try {
    writeDurably(copy, text, mode & 0o777)
    if (process.platform === 'darwin') attempt(() => keepCreationDate(copy, birthtime))
    if (replace(copy, file, () => expected === undefined || (existsSync(file) && readFileSync(file, 'utf8') === expected))) return true
    attempt(() => rmSync(copy, { force: true }))
    return false
  } catch (e) {
    attempt(() => rmSync(copy, { force: true }))
    throw e
  }
}

function attempt(action: () => void): void {
  try {
    action()
  } catch {
    return
  }
}

function writeDurably(file: string, text: string, mode: number): void {
  const fd = openSync(file, 'wx', mode)
  try {
    attempt(() => fchmodSync(fd, mode))
    writeFileSync(fd, text, 'utf8')
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function replace(copy: string, file: string, isExpected: () => boolean): boolean {
  for (let left = RENAME_ATTEMPTS - 1; ; left--) {
    try {
      if (!isExpected()) return false
      renameSync(copy, file)
      return true
    } catch (e) {
      if (process.platform !== 'win32' || left === 0 || !LOCKED.has((e as NodeJS.ErrnoException).code ?? '')) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_WAIT_MS)
    }
  }
}

function keepCreationDate(file: string, created: Date): void {
  utimesSync(file, created, created)
  const now = new Date()
  utimesSync(file, now, now)
}
