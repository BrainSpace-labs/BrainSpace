import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyUpdateAndQuit, prepareUpdate, type SelfUpdater } from '../selfUpdate'

const available = { version: '1.0.1', updateAvailable: true, updateReady: false, error: '' }

function updater(changes: Partial<SelfUpdater> = {}) {
  return {
    getLocalInfo: vi.fn(() => Promise.resolve({ baseUrl: 'https://example.com', updateAuthority: 'direct' })),
    checkForUpdate: vi.fn(() => Promise.resolve(available)),
    downloadUpdate: vi.fn(async () => {}),
    updateInfo: vi.fn(() => ({ ...available, updateReady: true })),
    applyUpdate: vi.fn(async () => {}),
    ...changes
  }
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

it('downloads the release and says that it is ready', async () => {
  const app = updater()
  expect(await prepareUpdate(app, '1.0.1')).toBe(true)
  expect(app.downloadUpdate).toHaveBeenCalledOnce()
})

it('leaves packages alone that something else updates, and builds without an address', async () => {
  for (const local of [
    { baseUrl: 'https://example.com', updateAuthority: 'external' },
    { baseUrl: '', updateAuthority: 'direct' }
  ]) {
    const app = updater({ getLocalInfo: () => Promise.resolve(local) })
    expect(await prepareUpdate(app, '1.0.1')).toBe(false)
    expect(app.checkForUpdate).not.toHaveBeenCalled()
  }
})

it('downloads only the release that was found to be newer', async () => {
  const app = updater()
  expect(await prepareUpdate(app, '1.0.2')).toBe(false)
  expect(app.downloadUpdate).not.toHaveBeenCalled()
})

it('is not ready when the check or the download fails', async () => {
  expect(await prepareUpdate(updater({ checkForUpdate: () => Promise.resolve({ ...available, error: 'offline' }) }), '1.0.1')).toBe(false)
  expect(await prepareUpdate(updater({ downloadUpdate: () => Promise.reject(new Error('offline')) }), '1.0.1')).toBe(false)
  expect(await prepareUpdate(updater({ updateInfo: () => ({ ...available, error: 'bad checksum' }) }), '1.0.1')).toBe(false)
})

it('quits after applying the update', async () => {
  const [tell, quit] = [vi.fn(() => Promise.resolve()), vi.fn()]
  await applyUpdateAndQuit(updater(), tell, quit)
  expect(tell).not.toHaveBeenCalled()
  expect(quit).toHaveBeenCalledOnce()
})

it.each([
  ['resolves with an error', { updateInfo: () => ({ ...available, error: 'the prepared files are gone' }) }],
  ['rejects', { applyUpdate: () => Promise.reject(new Error('read-only')) }]
])('logs and tells about a failed install before it quits when the updater %s', async (_how, changes) => {
  const [tell, quit] = [vi.fn(() => Promise.resolve()), vi.fn()]
  await applyUpdateAndQuit(updater(changes), tell, quit)
  expect(console.error).toHaveBeenCalledWith('installing the update failed', expect.any(Error))
  expect(tell).toHaveBeenCalledOnce()
  expect(quit).toHaveBeenCalledOnce()
  expect(tell.mock.invocationCallOrder[0]).toBeLessThan(quit.mock.invocationCallOrder[0])
})

it('quits also when it cannot tell about the failure', async () => {
  const quit = vi.fn()
  await applyUpdateAndQuit(updater({ applyUpdate: () => Promise.reject(new Error('read-only')) }), () => Promise.reject(new Error('no dialog')), quit)
  expect(quit).toHaveBeenCalledOnce()
})
