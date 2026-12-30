import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { joinAddressIn, linkLauncher, openLinksWithAppImage, ownAppImage } from '../linuxLinks'

const link = `https://sync.example.org/join/${'a'.repeat(32)}#${'b'.repeat(43)}`
const address = `brainspace://join?link=${encodeURIComponent(link)}`

it('finds the join address among the arguments the app was started with', () => {
  expect(joinAddressIn(['bun', 'main.js', address, ''].join('\0'))).toBe(address)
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
