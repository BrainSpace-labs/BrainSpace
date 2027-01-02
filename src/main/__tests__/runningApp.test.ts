import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handToRunningApp, takeAddressesFromLaterStarts } from '../runningApp'

describe.skipIf(process.platform === 'win32')('a second start of the app', () => {
  let dir: string
  let socketPath: string
  const servers: Server[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bs-app-'))
    socketPath = join(dir, 'app.sock')
  })
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))))
    rmSync(dir, { recursive: true, force: true })
  })

  const running = async (open: (address: string) => void): Promise<Server | null> => {
    const server = await takeAddressesFromLaterStarts(socketPath, open)
    if (server) servers.push(server)
    return server
  }

  it('hands its address to the running app', async () => {
    const opened: string[] = []
    await running((address) => opened.push(address))
    expect(await handToRunningApp(socketPath, 'brainspace://join?link=a')).toBe(true)
    expect(await handToRunningApp(socketPath, 'brainspace://join?link=b')).toBe(true)
    expect(opened).toEqual(['brainspace://join?link=a', 'brainspace://join?link=b'])
  })

  it('keeps its address when no app runs', async () => {
    expect(await handToRunningApp(socketPath, 'brainspace://join?link=a')).toBe(false)
  })

  it('leaves its address with a running app that is too busy to answer', async () => {
    const silent = createServer((socket) => socket.resume())
    servers.push(silent)
    await new Promise<void>((resolve) => silent.listen(socketPath, resolve))
    expect(await handToRunningApp(socketPath, 'brainspace://join?link=a', 50)).toBe(true)
  })

  it('takes over from an app that crashed', async () => {
    writeFileSync(socketPath, '')
    expect(await running(() => {})).not.toBeNull()
    expect(await handToRunningApp(socketPath, 'brainspace://join?link=a')).toBe(true)
  })

  it('leaves the addresses to the app that runs already', async () => {
    const opened: string[] = []
    await running((address) => opened.push(address))
    expect(await running(() => {})).toBeNull()
    await handToRunningApp(socketPath, 'brainspace://join?link=a')
    expect(opened).toHaveLength(1)
    expect(existsSync(socketPath)).toBe(true)
  })
})
