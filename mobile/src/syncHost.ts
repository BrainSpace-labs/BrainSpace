import type { OwnTarget, SyncTarget } from '../../src/shared/sync'
import type { Files } from '../../src/sync/files'
import { webdavFiles } from '../../src/sync/webdav'
import { EXISTS, type FilesOp } from './dispatch'
import { insideRoot } from './folderPath'
import { fromBase64, toBase64 } from '../../src/shared/base64'
import { answerOf, type ServerAnswer, type ServerRequest } from './httpAnswer'
import { native } from './native'

// The sync's side in the mobile app's window: the database worker runs the sync (sync.ts) and asks the window for
// the files of its target, the folder and the secrets, which only the window reaches through the native plug-in.

const isRedirect = (status: number): boolean => status >= 300 && status < 400 && status !== 304

/** `fetch` through the native plug-in: a WebDAV server needs to send no CORS headers, and bodies stay bytes. */
export const nativeFetch = (async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const body = init.body instanceof Uint8Array ? toBase64(init.body) : typeof init.body === 'string' ? toBase64(new TextEncoder().encode(init.body)) : undefined
  const answer = await native.http({ url, method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers).entries()), body, followRedirects: init.redirect !== 'error' })
  if (init.redirect === 'error' && isRedirect(answer.status)) throw new TypeError('The server sent the request elsewhere')
  return answerOf({ ...answer, body: fromBase64(answer.body) })
}) as typeof fetch

/** The files of a sync folder the picker gave. */
export function nativeFolderFiles(folder: string): Files {
  const at = (path: string) => insideRoot(folder, path)
  return {
    list: async (dir) => (await native.list(at(dir))).names,
    read: async (path) => {
      const { data } = await native.read(at(path))
      return data === null ? null : fromBase64(data)
    },
    // a write that found the file there answers `false`; the worker makes that FileExists again (sync.ts)
    write: async (path, data, options) => {
      const { written } = await native.write({ ...at(path), data: toBase64(data), replace: !!options?.replace })
      if (!written) throw new Error(`${EXISTS}${path}`)
    },
    remove: (path) => native.remove(at(path))
  }
}

const folders = new Map<string, Files>()
// a WebDAV target's files are not kept: they would keep its password after it was changed
const filesOf = (target: OwnTarget): Files => {
  if (target.kind === 'webdav') return webdavFiles({ ...target, fetch: nativeFetch })
  let found = folders.get(target.path)
  if (!found) {
    found = nativeFolderFiles(target.path)
    folders.set(target.path, found)
  }
  return found
}

export async function openPage(url: string): Promise<void> {
  if (!/^(https?:|mailto:)/i.test(url)) throw new Error('Only web and mail links can be opened')
  await native.openPage({ url })
}

/** What the worker asks the window for (dispatch.ts's host channels). */
export const syncHost = {
  'sync:openPage': openPage,
  'sync:request': async (url: string, request: ServerRequest): Promise<ServerAnswer> => {
    const response = await nativeFetch(url, request as RequestInit)
    return { status: response.status, headers: Object.fromEntries(response.headers.entries()), body: new Uint8Array(await response.arrayBuffer()) }
  },
  'sync:files': (target: OwnTarget, op: FilesOp, args: unknown[]) => (filesOf(target)[op] as (...a: unknown[]) => Promise<unknown>)(...args),
  'sync:folderExists': async (path: string) => (await native.folderExists(insideRoot(path, ''))).exists,
  'sync:folderNames': async (path: string) => (await native.list(insideRoot(path, ''))).names,
  'sync:makeFolder': (path: string) => native.makeFolder(insideRoot(path, '')),
  'secrets:get': async (name: string) => (await native.secretGet({ name })).value,
  'secrets:set': (name: string, value: string) => native.secretSet({ name, value }),
  'secrets:delete': (name: string) => native.secretDelete({ name })
}

/** The system's folder picker; null when cancelled. */
export async function pickSyncFolder(): Promise<SyncTarget | null> {
  const { root, name } = await native.pickFolder()
  if (!root) return null
  return { kind: 'folder', path: root, label: name ?? 'Folder' }
}
