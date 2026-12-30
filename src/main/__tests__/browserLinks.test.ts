import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { appSocketPath, joinAddressIn, linkLauncher, openLinksOnWindows, openLinksWithAppImage, ownAppImage } from '../browserLinks'

const link = `https://sync.example.org/join/${'a'.repeat(32)}#${'b'.repeat(43)}`
const address = `brainspace://join?link=${encodeURIComponent(link)}`

it('finds the join address among the arguments the app was started with', () => {
  expect(joinAddressIn(['bun', 'main.js', address, ''].join('\0'))).toBe(address)
  expect(joinAddressIn(`"C:\\Program Files\\BrainSpace\\bin\\bun.exe" "main.js" "${address}"`)).toBe(address)
  expect(joinAddressIn(['bun', 'main.js', 'brainspace://join', ''].join('\0'))).toBeNull()
})

it('knows the AppImage it runs from, not one that started it', () => {
  const env = { APPIMAGE: '/home/ada/BrainSpace.AppImage', APPDIR: '/tmp/.mount_Brain' }
  expect(ownAppImage(env, '/tmp/.mount_Brain/usr/lib/BrainSpace/bin/bun')).toBe('/home/ada/BrainSpace.AppImage')
  expect(ownAppImage(env, '/opt/BrainSpace/bin/bun')).toBeNull()
  expect(ownAppImage({}, '/opt/BrainSpace/bin/bun')).toBeNull()
})

it('quotes the path of the AppImage for the launcher', () => {
  expect(linkLauncher('/home/ada/My Apps/100%.AppImage')).toContain('Exec="/home/ada/My Apps/100%%.AppImage" %u\n')
  expect(linkLauncher('/a/$b.AppImage')).toContain('Exec="/a/\\\\$b.AppImage" %u\n')
})

it('registers the AppImage once, and again when it moved', async () => {
  const dataHome = mkdtempSync(join(tmpdir(), 'bs-links-'))
  onTestFinished(() => rmSync(dataHome, { recursive: true, force: true }))
  const register = vi.fn(async () => {})
  await openLinksWithAppImage('/a/BrainSpace.AppImage', dataHome, register)
  await openLinksWithAppImage('/a/BrainSpace.AppImage', dataHome, register)
  expect(register).toHaveBeenCalledTimes(1)
  await openLinksWithAppImage('/b/BrainSpace.AppImage', dataHome, register)
  expect(register).toHaveBeenCalledTimes(2)
  expect(readFileSync(join(dataHome, 'applications/brainspace-links.desktop'), 'utf8')).toContain('Exec="/b/BrainSpace.AppImage" %u')
})

it('tries again to register the AppImage after it failed', async () => {
  const dataHome = mkdtempSync(join(tmpdir(), 'bs-links-'))
  const register = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('no xdg-mime')).mockResolvedValue()
  await expect(openLinksWithAppImage('/a/BrainSpace.AppImage', dataHome, register)).rejects.toThrow('no xdg-mime')
  await openLinksWithAppImage('/a/BrainSpace.AppImage', dataHome, register)
  expect(register).toHaveBeenCalledTimes(2)
  rmSync(dataHome, { recursive: true, force: true })
})

it('registers the launcher beside its program on Windows, once', async () => {
  const command = '"C:\\Apps\\BrainSpace\\bin\\launcher.exe" "%1"'
  const added: string[][] = []
  let registered = false
  const run = (_program: string, args: string[]): Promise<string> => {
    if (args[0] === 'add') {
      added.push(args)
      registered ||= args.includes(command)
      return Promise.resolve('')
    }
    if (!registered) return Promise.reject(new Error('The system was unable to find the specified registry key or value.'))
    return Promise.resolve(`(Default)    REG_SZ    ${command}`)
  }
  await openLinksOnWindows('C:\\Apps\\BrainSpace\\bin\\bun.exe', run)
  expect(added).toEqual([
    ['add', 'HKCU\\Software\\Classes\\brainspace', '/ve', '/d', 'URL:BrainSpace', '/f'],
    ['add', 'HKCU\\Software\\Classes\\brainspace', '/v', 'URL Protocol', '/f'],
    ['add', 'HKCU\\Software\\Classes\\brainspace\\shell\\open\\command', '/ve', '/d', command, '/f']
  ])
  await openLinksOnWindows('C:\\Apps\\BrainSpace\\bin\\bun.exe', run)
  expect(added).toHaveLength(3)
})

it('names a pipe on Windows and a file in the data folder elsewhere', () => {
  expect(appSocketPath('C:\\Users\\Ada', 'win32')).toMatch(/^\\\\\.\\pipe\\brainspace-[0-9a-f]{32}$/)
  expect(appSocketPath('/home/ada', 'linux')).toBe(join('/home/ada', 'app.sock'))
})
