import { join } from 'node:path'
import { Store } from '../../src/main/db'
import { MemorySecrets } from '../../src/main/secrets'
import { Service } from '../../src/main/service'
import type { Handlers } from '../../src/main/serviceHandlers'
import type { SyncTarget } from '../../src/shared/sync'
import { FileExists, type Files } from '../../src/sync/files'
import { folderFiles } from '../../src/sync/folder'
import { dispatch, EXISTS, type FilesOp, type WindowHost } from './dispatch'
import type { MediaHost } from './fileHandlers'
import { insideRoot } from './folderPath'
import { PhoneSync, syncChannels } from './sync'
import { syncHost } from './syncHost'

function windowSide(dir: string, media: Map<string, Uint8Array>, secrets: MemorySecrets): Handlers {
  const files = (target: SyncTarget): Files => {
    if (target.kind !== 'folder') throw new Error('folders only here')
    const { root, path } = insideRoot(target.path, '')
    const inner = folderFiles(join(dir, root, path))
    return {
      ...inner,
      write: async (file, data, options) => {
        try {
          await inner.write(file, data, options)
        } catch (e) {
          if (e instanceof FileExists) throw new Error(`${EXISTS}${file}`, { cause: e })
          throw e
        }
      }
    }
  }
  return {
    'sync:files': (target: SyncTarget, op: FilesOp, args: unknown[]) => (files(target)[op] as (...a: unknown[]) => Promise<unknown>)(...args),
    'sync:folderExists': () => true,
    'sync:folderNames': async (path: string) => folderFiles(join(dir, insideRoot(path, '').root, insideRoot(path, '').path)).list(''),
    'sync:makeFolder': () => undefined,
    'sync:request': syncHost['sync:request'],
    'secrets:get': (name: string) => secrets.get(name),
    'secrets:set': (name: string, value: string) => secrets.set(name, value),
    'secrets:delete': (name: string) => secrets.delete(name),
    'media:list': () => new Map([...media].map(([name, data]) => [name, data.length])),
    'media:read': (names: string[]) => new Map(names.filter((n) => media.has(n)).map((n) => [n, media.get(n)!])),
    'media:write': (files: Map<string, Uint8Array>) => {
      for (const [name, data] of files) media.set(name, data)
    }
  }
}

export type Phone = ReturnType<typeof makePhone>

export function makePhone(dir: string, openPage: (page: string) => void = () => {}, name = 'phone') {
  const store = new Store(join(dir, `${name}.db`))
  const service = new Service(store)
  const media = new Map<string, Uint8Array>()
  const secrets = new MemorySecrets()
  const window = { ...windowSide(dir, media, secrets), 'sync:openPage': openPage }
  let id = 0
  const host = {
    call: async (channel: string, args: unknown[]) => {
      const response = await dispatch(window, { id: ++id, channel, args })
      if (!response.ok) throw new Error(response.error)
      return response.value
    },
    emit: () => {}
  } as unknown as WindowHost
  const mediaHost: MediaHost = {
    list: () => host.call('media:list', []) as Promise<Map<string, number>>,
    read: (names) => host.call('media:read', [names]) as Promise<Map<string, Uint8Array>>,
    write: async (files) => void (await host.call('media:write', [files]))
  }
  const sync = new PhoneSync({ store, service, host, media: mediaHost })
  const stop = async (): Promise<void> => {
    await sync.stop()
    store.close()
  }
  return { store, service, media, secrets, sync, channels: syncChannels(sync, service), stop }
}
