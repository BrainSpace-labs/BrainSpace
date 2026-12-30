// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DeckFilePreview, DeckFileResult, DeckInfo, ImportProgress, ImportResult } from '../../../src/shared/api'
import { App } from './App'

vi.mock('../../../src/renderer/src/platform', async (original) => ({ ...(await original<typeof import('../../../src/renderer/src/platform')>()), isMobile: true }))
vi.mock('../../../src/renderer/src/components/SyncSettings', () => ({ SyncSettings: () => <p>Sync options</p> }))
vi.mock('../../../src/renderer/src/components/CardContent', () => ({ CardContent: ({ content }: { content: string }) => <p>{content}</p> }))

const deck = (due: number): DeckInfo =>
  ({ id: 1, name: 'Biology', path: 'Biology', parentId: null, depth: 0, icon: null, total: 3, counts: { new: due, learning: 0, review: 0 } }) as DeckInfo

const preview: DeckFilePreview = {
  token: 4,
  fileName: 'biology.bsdeck',
  name: 'Biology',
  icon: null,
  description: '',
  author: null,
  exportedAt: 0,
  decks: 1,
  cards: 3,
  progress: false,
  cover: null,
  skipped: [],
  plan: { update: false, deckId: null, decks: { add: 1, update: 0 }, cards: { add: 3, update: 0, unchanged: 0 }, removed: [], conflicts: [], progress: 0 }
}
const imported: DeckFileResult = { deckId: 1, decksAdded: 1, decksUpdated: 0, added: 3, updated: 0, removed: 0, progress: 0, images: 0, undoToken: 9 }
const ankiResult: ImportResult = { added: 5, updated: 0, duplicates: 0, decksCreated: 1, skipped: 0 }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let root: Root
let host: HTMLElement
let stored: DeckInfo[]
let events: Map<string, Set<(payload?: unknown) => void>>
const api = {
  decks: vi.fn<() => Promise<DeckInfo[]>>(),
  openDeckFile: vi.fn<() => Promise<unknown>>(),
  importDeckFile: vi.fn<() => Promise<DeckFileResult>>(),
  undoChange: vi.fn<(token: number) => Promise<unknown>>(),
  minimizeWindow: vi.fn<() => Promise<void>>(),
  study: vi.fn<() => Promise<unknown>>(),
  sharedSpaceTakeOpenedLink: vi.fn<() => Promise<string | null>>(),
  sharedSpaceOpenLink: vi.fn<(url: string) => Promise<unknown>>(),
  sharedSpaceJoin: vi.fn<(url: string) => Promise<unknown>>(),
  settings: vi.fn<() => Promise<Record<string, unknown>>>(),
  sharedSpaces: vi.fn<() => Promise<unknown[]>>(),
  sharedSpacesLost: vi.fn<() => Promise<unknown[]>>(),
  syncSetFiles: vi.fn<(on: boolean) => Promise<unknown>>(),
  syncStatus: vi.fn<() => Promise<unknown>>()
}

const settle = (step: () => void): Promise<void> => act(() => Promise.resolve(step()))

const subscribe = (name: string) => (handler: (payload?: unknown) => void) => {
  const handlers = events.get(name) ?? new Set()
  handlers.add(handler)
  events.set(name, handlers)
  return () => void handlers.delete(handler)
}
const emit = (name: string, payload?: unknown): Promise<void> =>
  settle(() => {
    for (const handler of [...(events.get(name) ?? [])]) handler(payload)
  })
const back = (): Promise<void> => emit('onBack')
const progress = (payload: ImportProgress): Promise<void> => emit('onImportProgress', payload)

const text = (): string => document.body.textContent ?? ''
const dialogName = (element: Element): string | null | undefined =>
  element.getAttribute('aria-label') ?? document.getElementById(element.getAttribute('aria-labelledby') ?? '')?.textContent
const dialog = (label: string): Element | null => [...document.querySelectorAll('[role="dialog"]')].find((element) => dialogName(element) === label) ?? null
const currentTab = (): string | undefined => host.querySelector('nav [aria-current="page"]')?.textContent ?? undefined
const click = (label: string, within: ParentNode = document): Promise<void> =>
  settle(() => {
    const button = [...within.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label))
    if (!button) throw new Error(`No button ${label}`)
    button.click()
  })
const render = (): Promise<void> => settle(() => root.render(<App />))

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  events = new Map()
  stored = []
  vi.resetAllMocks()
  api.decks.mockImplementation(() => Promise.resolve(stored))
  api.openDeckFile.mockResolvedValue(preview)
  api.importDeckFile.mockImplementation(() => {
    stored = [deck(3)]
    return Promise.resolve(imported)
  })
  api.undoChange.mockImplementation(() => {
    stored = []
    return Promise.resolve({ relocated: 0 })
  })
  api.minimizeWindow.mockResolvedValue()
  api.sharedSpaceTakeOpenedLink.mockResolvedValue(null)
  api.settings.mockResolvedValue({})
  api.sharedSpaces.mockResolvedValue([])
  api.sharedSpacesLost.mockResolvedValue([])
  api.syncStatus.mockResolvedValue({ cloud: { target: null }, server: { target: null }, library: { files: false, left: [] } })
  api.study.mockResolvedValue({ item: null, counts: { new: 0, learning: 0, review: 0 }, nextLearningAt: null, showQuestionWithAnswer: false })
  window.api = new Proxy(api, {
    get: (target, name: string) => target[name as keyof typeof api] ?? (name.startsWith('on') ? subscribe(name) : () => Promise.resolve(null))
  }) as unknown as typeof window.api
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

it('keeps the result of a deck file import open after the first decks appear, and undoes it', async () => {
  await render()
  await click('Import a deck')
  await click('Import', dialog('Import deck')!)
  expect(dialog('Deck imported')?.textContent).toContain('3 cards imported into “Biology”')
  expect(host.textContent).toContain('cards to study today')
  await click('Undo', dialog('Deck imported')!)
  expect(api.undoChange).toHaveBeenCalledWith(9)
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(host.textContent).toContain('Bring your cards')
  expect(host.textContent).toContain('The import was undone')
})

it('closes the import preview and the result with back before leaving the tab', async () => {
  await render()
  await click('Settings')
  await click('Import a deck')
  await back()
  expect(dialog('Import deck')).toBeNull()
  expect(currentTab()).toBe('Settings')
  await click('Import a deck')
  await click('Import', dialog('Import deck')!)
  expect(dialog('Deck imported')).not.toBeNull()
  await back()
  expect(dialog('Deck imported')).toBeNull()
  expect(currentTab()).toBe('Settings')
  await back()
  expect(currentTab()).toBe('Learn')
  expect(api.minimizeWindow).not.toHaveBeenCalled()
  await back()
  expect(api.minimizeWindow).toHaveBeenCalledOnce()
})

it('still closes the sync screen with back', async () => {
  await render()
  await click('Settings')
  await click('Sync')
  expect(text()).toContain('Sync options')
  await back()
  expect(text()).not.toContain('Sync options')
  expect(currentTab()).toBe('Settings')
})

it('ignores back while a deck file is imported, and handles it again after a failure', async () => {
  const running = deferred<DeckFileResult>()
  api.importDeckFile.mockReturnValue(running.promise)
  await render()
  await click('Import a deck')
  await click('Import', dialog('Import deck')!)
  await back()
  expect(dialog('Importing “Biology”')).not.toBeNull()
  expect(api.minimizeWindow).not.toHaveBeenCalled()
  await settle(() => running.reject(new Error('No space left')))
  expect(text()).toContain('No space left')
  expect(dialog('Import deck')).not.toBeNull()
  await back()
  expect(dialog('Import deck')).toBeNull()
})

it('shows the progress of an Anki import across tabs, and allows one import at a time', async () => {
  const running = deferred<unknown>()
  api.openDeckFile.mockReturnValue(running.promise)
  await render()
  await click('Import a deck')
  expect(dialog('Importing Anki package')).toBeNull()
  expect(host.textContent).toContain('Opening…')
  await click('Settings')
  await click('Import a deck')
  expect(api.openDeckFile).toHaveBeenCalledOnce()
  await progress({ phase: 'cards', done: 1, total: 5 })
  expect(dialog('Importing Anki package')).not.toBeNull()
  await back()
  expect(currentTab()).toBe('Settings')
  await progress({ phase: 'done', done: 1, total: 1 })
  await settle(() => running.resolve({ anki: ankiResult }))
  expect(dialog('Importing Anki package')).toBeNull()
  expect(text()).toContain('Imported 5 cards')
  await click('Import a deck')
  expect(api.openDeckFile).toHaveBeenCalledTimes(2)
})

it('takes the progress away when an Anki import fails without a last event', async () => {
  const running = deferred<unknown>()
  api.openDeckFile.mockReturnValue(running.promise)
  await render()
  await click('Import a deck')
  await progress({ phase: 'images', done: 1, total: 5 })
  await settle(() => running.reject(new Error('The package is damaged')))
  expect(dialog('Importing Anki package')).toBeNull()
  expect(text()).toContain('The package is damaged')
})

it('updates the counts when back ends a study session', async () => {
  stored = [deck(3)]
  await render()
  await click('Study now')
  expect(text()).toContain('Nothing due')
  stored = [deck(0)]
  await back()
  expect(text()).not.toContain('Nothing due')
  expect(text()).toContain('All done for today')
})

it('says why the database did not open, and retries by reloading the window', async () => {
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
  api.decks.mockRejectedValue(new Error('Could not open the database: locked'))
  await render()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not open the database: locked')
  await click('Try again')
  expect(reload).toHaveBeenCalledOnce()
})

it('keeps the decks when a later refresh fails', async () => {
  stored = [deck(3)]
  await render()
  api.decks.mockRejectedValue(new Error('disk error'))
  await emit('onDataChanged')
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(text()).toContain('Biology')
  expect(text()).toContain('Could not refresh the decks: disk error')
})

const LINK = 'https://sync.example.org/join/1#secret'
const JOIN = 'Join a shared space'
const mount = { doc: 'd1', path: 'Algebra', role: 'write', owner: 'ada' }

function offerSpace(): void {
  api.sharedSpaceTakeOpenedLink.mockResolvedValueOnce(LINK)
  api.sharedSpaceOpenLink.mockResolvedValue({ serverUrl: 'https://sync.example.org', connectedTo: 'https://sync.example.org', next: 'join', name: 'Algebra', owner: 'ada', role: 'write', path: null })
  api.sharedSpaceJoin.mockImplementation(() => {
    stored = [{ ...deck(3), name: 'Rings', path: 'Rings', folderPath: 'Algebra' }]
    return Promise.resolve(mount)
  })
}

it('joins the space of a link that opened the app, and shows its decks', async () => {
  offerSpace()
  await render()
  await click('Settings')
  expect(api.sharedSpaceOpenLink).toHaveBeenCalledWith(LINK)
  expect(dialog(JOIN)?.textContent).toContain('Algebra')
  expect(dialog(JOIN)?.textContent).toContain('You get its decks here')
  expect(dialog(JOIN)?.textContent).not.toContain('Location')
  await click('Join space', dialog(JOIN)!)
  expect(api.sharedSpaceJoin).toHaveBeenCalledWith(LINK)
  expect(api.syncSetFiles).not.toHaveBeenCalled()
  expect(dialog(JOIN)).toBeNull()
  expect(currentTab()).toBe('Learn')
  expect(text()).toContain('You joined “Algebra”')
  expect(text()).toContain('Rings')
})

it('opens a space the user is in without saying that they joined', async () => {
  offerSpace()
  api.sharedSpaceOpenLink.mockResolvedValue({ serverUrl: 'https://sync.example.org', connectedTo: 'https://sync.example.org', next: 'open', name: 'Algebra', owner: 'ada', role: 'write', path: 'Algebra' })
  await render()
  await click('Open space', dialog(JOIN)!)
  expect(dialog(JOIN)).toBeNull()
  expect(text()).not.toContain('You joined')
})

it('lists a deck only for the user apart from the decks of the space', async () => {
  api.sharedSpaces.mockResolvedValue([{ ...mount, members: [{ name: 'ada', role: 'owner', state: 'member', me: false, here: false }, { name: 'bob', role: 'write', state: 'member', me: true, here: false }] }])
  stored = [
    { ...deck(3), name: 'Rings', path: 'Rings', folderPath: 'Algebra' },
    { ...deck(3), id: 2, name: 'My plan', path: 'My plan', folderPath: 'Algebra/Private' }
  ]
  await render()
  const groups = [...host.querySelectorAll('section')].map((section) => section.textContent ?? '')
  expect(groups.find((group) => group.startsWith('Algebra'))).toContain('Rings')
  expect(groups.find((group) => group.startsWith('Algebra'))).not.toContain('My plan')
  expect(groups.find((group) => group.startsWith('Decks'))).toContain('My plan')
})

it('takes a link that arrives while the app is open, and closes it with the back button', async () => {
  await render()
  expect(dialog(JOIN)).toBeNull()
  offerSpace()
  await emit('onSharedSpaceLinkOpened')
  expect(dialog(JOIN)).not.toBeNull()
  await back()
  expect(dialog(JOIN)).toBeNull()
  expect(api.minimizeWindow).not.toHaveBeenCalled()
})

it('closes the dialog with one press of back while its close button has the focus', async () => {
  offerSpace()
  await render()
  await settle(() => dialog(JOIN)!.querySelector<HTMLElement>('button[aria-label="Close"]')!.focus())
  await back()
  expect(dialog(JOIN)).toBeNull()
})

it('starts joining from the settings', async () => {
  await render()
  await click('Settings')
  await click(JOIN)
  expect(dialog(JOIN)?.querySelector('input')).not.toBeNull()
})

it('says when Android ended the app during a sign-in', async () => {
  await render()
  await emit('onSignInLost')
  expect(text()).toContain('The sign-in was interrupted. Start it again.')
})
