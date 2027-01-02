import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Store } from '../../src/main/db'
import { MediaStore } from '../../src/main/media'
import { Service } from '../../src/main/service'
import { SyncController } from '../../src/main/sync'
import { DiskLibrary } from '../../src/main/library'
import { Notes } from '../../src/main/notes'
import { SYNC_FILES_SETTING } from '../../src/sync/controller'
import { makePhone, type Phone } from './phoneHarness'

// The mobile app's sync against a desktop's, through one folder: the window's side is played by folderFiles on a
// folder here (the native plug-in's part), behind `dispatch`, so errors reach the worker as messages, as they do.

let dir: string
let stop: (() => Promise<void>)[]

function phone(): Phone {
  const made = makePhone(dir)
  stop.push(made.stop)
  return made
}

function desktop() {
  const store = new Store(join(dir, 'desktop.db'))
  const service = new Service(store)
  const media = new MediaStore(join(dir, 'desktop-media'))
  const notes = new Notes(join(dir, 'desktop-notes'))
  mkdirSync(notes.root, { recursive: true })
  service.setSetting(SYNC_FILES_SETTING, true)
  const library = new DiskLibrary({ service, notes: () => notes, trash: (file) => Promise.resolve(rmSync(file, { recursive: true })) })
  const sync = new SyncController({ store, service, media, backupDir: join(dir, 'backups'), emit: () => {}, changed: () => {}, library })
  stop.push(async () => {
    await sync.stop()
    store.close()
  })
  return { service, media, sync, notes }
}

const fronts = (service: Service): string[] => service.searchCards('', null, 100).map((c) => c.front).sort()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'brainspace-mobile-sync-'))
  stop = []
})
afterEach(async () => {
  for (const s of stop) await s()
  rmSync(dir, { recursive: true, force: true })
})

describe('sync in the mobile app', () => {
  it('syncs cards and images with a desktop through a folder, both ways', async () => {
    const pc = desktop()
    pc.media.save('pic.png', new Uint8Array([1, 2, 3]))
    pc.service.addCard({ deckId: 1, front: '<img src="pic.png">', back: 'x', tags: '' })
    await pc.sync.connect({ target: { kind: 'folder', path: join(dir, 'Sync', 'BrainSpace') }, password: 'a long sync password' })

    const p = phone()
    const found = await p.sync.inspect({ kind: 'folder', path: 'Sync', label: 'Sync' })
    expect(found).toEqual({ target: { kind: 'folder', path: 'Sync#BrainSpace', label: 'Sync/BrainSpace' }, exists: true, encrypted: true })
    await p.sync.connect({ target: found.target, password: 'a long sync password' })
    expect(fronts(p.service)).toEqual(['<img src="pic.png">'])
    expect(p.media.get('pic.png')).toEqual(new Uint8Array([1, 2, 3]))

    // an image the window saved after the sync started
    p.media.set('phone.png', new Uint8Array([4, 5]))
    p.service.addCard({ deckId: p.service.decks()[0].id, front: '<img src="phone.png">', back: 'y', tags: '' })
    expect((await p.sync.now()).cloud.error).toBeNull()
    await pc.sync.now()
    expect(fronts(pc.service)).toEqual(['<img src="phone.png">', '<img src="pic.png">'])
    expect(new Uint8Array(pc.media.read('phone.png')!)).toEqual(new Uint8Array([4, 5]))
  })

  it('has the folders of the desktop with their decks, and leaves the notes there alone', async () => {
    const pc = desktop()
    const note = join(pc.notes.root, 'Math', 'Algebra', 'Rings.md')
    mkdirSync(join(note, '..'), { recursive: true })
    writeFileSync(note, '# Rings')
    const deck = pc.service.createDeck('Groups', null).id
    pc.service.setSetting('deckFolders', { [deck]: 'Math/Algebra' })
    const target = { kind: 'folder', path: join(dir, 'Sync', 'BrainSpace') } as const
    await pc.sync.connect({ target, password: 'a long sync password' })

    const p = phone()
    const folderOf = (name: string): string | null | undefined => p.service.decks().find((d) => d.name === name)?.folderPath
    const { target: found } = await p.sync.inspect({ kind: 'folder', path: 'Sync' })
    await p.sync.connect({ target: found, password: 'a long sync password' })
    expect(folderOf('Groups')).toBe('Math/Algebra')

    renameSync(join(pc.notes.root, 'Math'), join(pc.notes.root, 'Maths'))
    pc.service.relocateDeckFolders('Math', 'Maths')
    p.service.addCard({ deckId: p.service.decks().find((d) => d.name === 'Groups')!.id, front: 'What is a group?', back: 'x', tags: '' })
    for (let round = 0; round < 3; round++) for (const { sync } of [pc, p]) expect((await sync.now()).cloud.error).toBeNull()
    expect(folderOf('Groups')).toBe('Maths/Algebra')
    expect(fronts(pc.service)).toEqual(['What is a group?'])
    expect(readFileSync(join(pc.notes.root, 'Maths', 'Algebra', 'Rings.md'), 'utf8')).toBe('# Rings')
    expect(existsSync(join(pc.notes.root, 'Math'))).toBe(false)

    await p.stop()
    stop = stop.filter((one) => one !== p.stop)
    const again = phone()
    await again.sync.now()
    await pc.sync.now()
    expect(again.service.decks().find((d) => d.name === 'Groups')?.folderPath).toBe('Maths/Algebra')
    expect(existsSync(join(pc.notes.root, 'Maths', 'Algebra', 'Rings.md'))).toBe(true)
  })

  it('keeps the vault key in the secrets, not in the database', async () => {
    const p = phone()
    await p.sync.connect({ target: { kind: 'folder', path: 'Sync', label: 'Sync' }, password: 'a long sync password' })
    expect(await p.secrets.get(`${(p.service.settings().sync as { device: string }).device}/cloud`)).toContain('"vault":"')
    expect(JSON.stringify(p.service.settings().sync)).not.toContain('"vault":"')
  })

  it('keeps the sync setting from the window', async () => {
    const p = phone()
    await p.sync.connect({ target: { kind: 'folder', path: 'Sync' }, password: null, unencrypted: true })
    expect(await (p.channels['settings:get'] as () => Promise<Record<string, unknown>>)()).not.toHaveProperty('sync')
    expect(() => (p.channels['settings:set'] as (k: string, v: unknown) => void)('sync', {})).toThrow('cannot be changed')
  })
})
