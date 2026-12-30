import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../../src/main/db'
import { DiskLibrary } from '../../src/main/library'
import { MediaStore } from '../../src/main/media'
import { Notes } from '../../src/main/notes'
import { Service } from '../../src/main/service'
import { SyncController } from '../../src/main/sync'
import { fromBase64, toBase64 } from '../../src/shared/base64'
import { DEFAULT_SPACE_DEFAULTS, generateSpace } from '../../src/shared/spaces'
import { available, fillInSignIn, startTestServer, type TestServer } from '../../src/sync/__tests__/serverHarness'
import { SYNC_FILES_SETTING, type SyncCore } from '../../src/sync/controller'
import type { BrainSpaceNative } from './native'
import { makePhone, type Phone } from './phoneHarness'

type NativeRequest = Parameters<BrainSpaceNative['http']>[0]

vi.mock('./native', () => ({
  native: {
    http: async ({ url, method, headers, body, followRedirects }: NativeRequest) => {
      const response = await fetch(url, { method, headers, body: body === undefined ? undefined : (fromBase64(body) as BodyInit), redirect: followRedirects ? 'follow' : 'manual' })
      return { status: response.status, headers: Object.fromEntries(response.headers.entries()), body: toBase64(new Uint8Array(await response.arrayBuffer())) }
    }
  }
}))

interface Computer {
  service: Service
  sync: SyncController
  root: string
}

let server: TestServer
let dir: string
let running: { sync: SyncCore; stop: () => Promise<void> }[]

async function computer(user: string): Promise<Computer> {
  const store = new Store(join(dir, `${user}.db`))
  const service = new Service(store)
  const notes = new Notes(join(dir, `${user}-notes`))
  mkdirSync(notes.root, { recursive: true })
  service.setSetting(SYNC_FILES_SETTING, true)
  const sync: SyncController = new SyncController({
    store,
    service,
    media: new MediaStore(join(dir, `${user}-media`)),
    backupDir: join(dir, `${user}-backups`),
    emit: () => {},
    changed: () => {},
    openExternal: (page) => void fillInSignIn(page, user, `password of ${user}`).then((back) => fetch(back)),
    library: new DiskLibrary({ service, notes: () => notes, trash: (file) => Promise.resolve(rmSync(file, { recursive: true })) })
  })
  running.push({
    sync,
    stop: async () => {
      await sync.stop()
      store.close()
    }
  })
  const { target } = await sync.signIn(server.url, 'browser')
  await sync.connect({ target, password: `sync password of ${user}` })
  return { service, sync, root: notes.root }
}

function phone(user: string): Phone {
  const made: Phone = makePhone(
    dir,
    (page) => {
      void fillInSignIn(page, user, `password of ${user}`).then((back) => {
        expect(back.href).toMatch(/^brainspace:\/\/signed-in\?/)
        expect(made.sync.answerSignIn(back.href.replace(/state=[^&]*/, 'state=other'))).toBe(false)
        expect(made.sync.answerSignIn(back.href)).toBe(true)
      })
    },
    `${user}-phone`
  )
  running.push(made)
  return made
}

async function connect(p: Phone, user: string): Promise<void> {
  const { target } = await p.sync.signIn(server.url, 'browser')
  await p.sync.connect({ target, password: `sync password of ${user}` })
}

async function settle(): Promise<void> {
  for (let round = 0; round < 3; round++) for (const { sync } of running) expect((await sync.now()).server.error).toBeNull()
}

const fronts = ({ service }: { service: Service }): string[] => service.searchCards('', null, 100).map((card) => card.front).sort()

function put({ root }: Computer, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

const read = ({ root }: Computer, path: string): string | null => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null)

function addDeck({ service }: { service: Service }, name: string, folder: string, front: string): void {
  const { id } = service.createDeck(name, null)
  service.setSetting('deckFolders', { ...(service.settings().deckFolders as object), [id]: folder })
  service.addCard({ deckId: id, front, back: 'x', tags: '' })
}

async function sharedAlgebra(ada: Computer, role: 'write' | 'read' = 'write'): Promise<string> {
  put(ada, 'Algebra/Groups.md', '# Groups')
  ada.service.setSetting('spaces', { Algebra: generateSpace([], DEFAULT_SPACE_DEFAULTS) })
  addDeck(ada, 'Rings', 'Algebra', 'What is a ring?')
  expect(await ada.sync.shareSpace('Algebra')).toMatchObject({ shared: true, reason: null })
  return (await ada.sync.sharedSpaceCreateLink('Algebra', { role, expiresInDays: 7, uses: null })).links[0].url!
}

describe.skipIf(!available)('joining a shared space on the phone', () => {
  beforeAll(async () => {
    server = await startTestServer(['ada', 'bob', 'eve', 'carl', 'dora', 'finn', 'gina', 'hana', 'ivo'])
  }, 180_000)
  afterAll(() => server?.stop())
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'brainspace-phone-'))
    running = []
  })
  afterEach(async () => {
    for (const { stop } of running) await stop()
    rmSync(dir, { recursive: true, force: true })
  })

  it('signs in through the browser, joins with the link and studies the decks of the space', async () => {
    const ada = await computer('ada')
    const url = await sharedAlgebra(ada)
    const p = phone('bob')
    expect(await p.sync.sharedSpaceOpenLink(url)).toMatchObject({ next: 'connect', serverUrl: server.url })
    await connect(p, 'bob')
    expect(await p.sync.sharedSpaceOpenLink(url)).toMatchObject({ next: 'join', name: 'Algebra', owner: 'ada' })
    expect(await p.sync.sharedSpaceJoin(url)).toMatchObject({ path: 'Algebra' })
    await settle()
    expect(fronts(p)).toEqual(['What is a ring?'])
    const rings = p.service.decks().find((deck) => deck.name === 'Rings')!
    expect(rings.folderPath).toBe('Algebra')
    expect(await p.sync.sharedSpaceOpenLink(url)).toMatchObject({ next: 'open', path: 'Algebra' })

    p.service.addCard({ deckId: rings.id, front: 'What is an ideal?', back: 'x', tags: '' })
    await settle()
    expect(fronts(ada)).toEqual(['What is a ring?', 'What is an ideal?'])
    expect(read(ada, 'Algebra/Groups.md')).toBe('# Groups')
  }, 60_000)

  it('brings a space joined on the phone to the computer with its notes, and both keep them when the membership ends', async () => {
    const eve = await computer('eve')
    const url = await sharedAlgebra(eve)
    const p = phone('carl')
    await connect(p, 'carl')
    await p.sync.sharedSpaceJoin(url)
    const carl = await computer('carl')
    await settle()
    expect(read(carl, 'Algebra/Groups.md')).toBe('# Groups')
    expect(carl.sync.sharedSpaces()).toMatchObject([{ path: 'Algebra', owner: 'eve' }])

    await eve.sync.sharedSpaceRemove('Algebra', 'carl')
    expect((await p.sync.now()).server.error).toBeNull()
    await settle()
    expect(p.sync.sharedSpaces()).toEqual([])
    expect(carl.sync.sharedSpaces()).toEqual([])
    expect(read(carl, 'Algebra/Groups.md')).toBe('# Groups')
    expect(read(eve, 'Algebra/Groups.md')).toBe('# Groups')
    expect(fronts(p)).toEqual(['What is a ring?'])
    expect(fronts(carl)).toEqual(['What is a ring?'])
  }, 60_000)

  it('ends the sign-in when the phone cannot open its page', async () => {
    const p = makePhone(dir, () => {
      throw new Error('No app on this device can open the page')
    })
    running.push(p)
    await expect(p.sync.signIn(server.url, 'browser')).rejects.toThrow('No app on this device can open the page')
  })

  it('gets spaces joined on the computer, and joins again after signing out', async () => {
    const dora = await computer('dora')
    const url = await sharedAlgebra(dora, 'read')
    const finn = await computer('finn')
    await finn.sync.sharedSpaceJoin(url)
    const p = phone('finn')
    await connect(p, 'finn')
    await settle()
    expect(p.sync.sharedSpaces()).toMatchObject([{ path: 'Algebra', role: 'read' }])

    await p.sync.disconnect('server')
    expect(p.sync.sharedSpaces()).toEqual([])
    expect(fronts(p)).toEqual(['What is a ring?'])
    await connect(p, 'finn')
    await settle()
    const [{ path }] = finn.sync.sharedSpaces()
    expect(p.sync.sharedSpaces()).toMatchObject([{ path }])
    expect(read(finn, `${path}/Groups.md`)).toBe('# Groups')
    expect(read(dora, 'Algebra/Groups.md')).toBe('# Groups')
    expect(new Set(fronts(finn))).toEqual(new Set(['What is a ring?']))
    expect(fronts(dora)).toEqual(['What is a ring?'])
  }, 60_000)
})
