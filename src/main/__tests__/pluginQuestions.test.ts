import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CALENDAR_SETTING, readCalendarEvents } from '../../shared/calendar'
import type { PluginInfo, PluginQuestion } from '../../shared/plugins'
import { readSpaces, type SpaceModule } from '../../shared/spaces'
import { Store } from '../db'
import { InternalMcp, McpController } from '../mcp'
import type { DataAccess } from '../mcpData'
import { MediaStore } from '../media'
import { Notes } from '../notes'
import { hostHandler, type HostContext } from '../pluginHostApi'
import { mcpQuestions } from '../mcpQuestions'
import { PluginQuestions, quoted } from '../pluginQuestions'
import type { PluginTools } from '../pluginTools'
import { Service } from '../service'

const NOT_ALLOWED = /did not allow/

class CaseInsensitiveNotes extends Notes {
  override absolute(path: string): string {
    const real = path.split('/').reduce((folder, part) => {
      const names = existsSync(super.absolute(folder)) ? readdirSync(super.absolute(folder)) : []
      const name = names.find((n) => n.toLowerCase() === part.toLowerCase()) ?? part
      return folder ? `${folder}/${name}` : name
    }, '')
    return super.absolute(real)
  }
}

let dir: string
let store: Store
let service: Service
let media: MediaStore
let notes: Notes
let shown: (PluginQuestion | null)[]
let reply: ((question: PluginQuestion) => void) | null
let windowOpen: boolean
let questions: PluginQuestions
let internal: InternalMcp
let client: Client
let trashed: string[]

const notesAccess = () => ({ notes: () => notes, trash: (path: string) => !!trashed.push(path) })
const dataAccess = { plugins: { list: () => [{ id: 'helper', name: 'Study helper' } as PluginInfo], setEnabled: () => Promise.resolve() } } as unknown as DataAccess
const otherPlugin: PluginTools = {
  list: () => [{ pluginId: 'quiz', pluginName: 'Quiz', tool: { name: 'quiz_ask', description: 'Asks.', arguments: {} } }],
  call: () => Promise.resolve('asked')
}

const connectTo = async (url: string, token: string): Promise<Client> => {
  const made = new Client({ name: 'test', version: '1.0.0' })
  await made.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  return made
}
const start = async (timeout?: number): Promise<void> => {
  questions = new PluginQuestions((question) => {
    shown.push(question)
    if (question && reply) queueMicrotask(() => reply?.(question))
    return windowOpen
  }, timeout)
  internal = new InternalMcp(service, media, () => {}, otherPlugin, notesAccess(), dataAccess, questions)
  const endpoint = (await internal.endpoint('helper'))!
  client = await connectTo(endpoint.url, endpoint.token)
}
const call = async (name: string, args: Record<string, unknown> = {}, from = client): Promise<Record<string, unknown>> => {
  const result = (await from.callTool({ name, arguments: args })) as { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean }
  if (result.isError) throw new Error(result.content[0].text)
  return result.structuredContent ?? { text: result.content[0].text }
}
const asked = (): PluginQuestion[] => shown.filter((question) => question !== null)
const answerWith = (allowed: boolean): void => {
  reply = (question) => questions.answer(question.id, allowed)
}
const addDeck = (name: string, cards = 2): number => {
  service.addCards(name, Array.from({ length: cards }, (_, i) => ({ front: `${name} ${i}`, back: 'Answer' })))
  return service.decks().find((d) => d.name === name)!.id
}
const cardsOf = (deck: number): number[] => service.listCards(deck, 0, 100).cards.map((c) => c.id)

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'brainspace-questions-'))
  store = new Store(join(dir, 'test.db'))
  service = new Service(store)
  media = new MediaStore(join(dir, 'media'))
  notes = new Notes(join(dir, 'notes'))
  shown = []
  trashed = []
  reply = null
  windowOpen = true
  await start()
})
afterEach(async () => {
  await client.close()
  await internal.stop()
  store.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

describe('a plug-in that wants to delete something', () => {
  it('runs it once when the user allows it, and names the plug-in, the deck and its cards', async () => {
    const deck = addDeck('Biology', 3)
    answerWith(true)
    expect(await call('delete_deck', { deck_id: deck })).toMatchObject({ deleted: 'Biology', cards: 3 })
    expect(asked()).toEqual([
      { id: expect.any(String) as string, title: 'Study helper wants to delete a deck', text: 'This deletes the deck “Biology” with its 3 cards.', action: 'Delete' }
    ])
    expect(service.decks().some((d) => d.id === deck)).toBe(false)
    expect(shown.at(-1)).toBeNull()
  })

  it('does not run it when the user says no', async () => {
    const deck = addDeck('Biology')
    answerWith(false)
    await expect(call('delete_deck', { deck_id: deck })).rejects.toThrow(NOT_ALLOWED)
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
  })

  it('does not run it without an answer in time, and takes the question away', async () => {
    await client.close()
    await internal.stop()
    await start(30)
    const deck = addDeck('Biology')
    await expect(call('delete_deck', { deck_id: deck })).rejects.toThrow(NOT_ALLOWED)
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
    expect(questions.current()).toBeNull()
    expect(shown.at(-1)).toBeNull()
  })

  it('does not run it without a window', async () => {
    windowOpen = false
    const deck = addDeck('Biology')
    await expect(call('delete_deck', { deck_id: deck })).rejects.toThrow(NOT_ALLOWED)
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
  })

  it('does not run it when the plug-in is stopped while the question is open', async () => {
    const deck = addDeck('Biology')
    const deleting = expect(call('delete_deck', { deck_id: deck })).rejects.toThrow(NOT_ALLOWED)
    await expect.poll(() => questions.current()).not.toBeNull()
    internal.revoke('helper')
    await deleting
    expect(questions.current()).toBeNull()
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
  })

  it('does not run it when the server stops, which does not wait for an answer', async () => {
    const deck = addDeck('Biology')
    const deleting = call('delete_deck', { deck_id: deck }).catch(() => 'failed')
    await expect.poll(() => questions.current()).not.toBeNull()
    await internal.stop()
    expect(await deleting).toBe('failed')
    expect(questions.current()).toBeNull()
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
  })

  it('takes the question away when the request is closed', async () => {
    const deck = addDeck('Biology')
    const deleting = call('delete_deck', { deck_id: deck }).catch(() => 'failed')
    await expect.poll(() => questions.current()).not.toBeNull()
    await client.close()
    expect(await deleting).toBe('failed')
    await expect.poll(() => questions.current()).toBeNull()
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
  })

  it('asks one question after the other, and an unknown or later id answers nothing', async () => {
    const first = addDeck('Biology')
    const second = addDeck('Physics')
    const one = call('delete_deck', { deck_id: first })
    await expect.poll(() => questions.current()?.text).toContain('Biology')
    const two = expect(call('delete_deck', { deck_id: second })).rejects.toThrow(NOT_ALLOWED)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(asked()).toHaveLength(1)
    questions.answer('unknown', true)
    expect(questions.current()?.text).toContain('Biology')
    questions.answer(asked()[0].id, true)
    await one
    await expect.poll(() => questions.current()?.text).toContain('Physics')
    questions.answer(asked()[0].id, true)
    expect(questions.current()?.text).toContain('Physics')
    questions.answer(asked()[1].id, false)
    await two
    expect(service.decks().some((d) => d.id === first)).toBe(false)
    expect(service.decks().some((d) => d.id === second)).toBe(true)
  })

  it('does not run it when what it would delete changed while the question was open', async () => {
    const deck = addDeck('Biology')
    const deleting = expect(call('delete_deck', { deck_id: deck })).rejects.toThrow('changed while')
    await expect.poll(() => questions.current()).not.toBeNull()
    service.addCards('Biology', [{ front: 'New', back: 'Card' }])
    questions.answer(questions.current()!.id, true)
    await deleting
    expect(service.decks().some((d) => d.id === deck)).toBe(true)
  })
})

describe('when something changes while the question is open', () => {
  const allowAfter = async (name: string, args: Record<string, unknown>, change: () => void): Promise<string> => {
    const running = call(name, args).then(() => 'done', (error: Error) => error.message)
    await expect.poll(() => questions.current()).not.toBeNull()
    change()
    questions.answer(questions.current()!.id, true)
    return running
  }
  const editCard = (id: number, fields: { front?: string; back?: string; tags?: string }): void => {
    const { deckId, front, back, tags } = service.getCard(id)
    service.updateCard(id, { deckId, front, back, tags, ...fields })
  }
  const editModules = (change: (module: SpaceModule) => SpaceModule): void => {
    const spaces = readSpaces(service.settings().spaces)
    const groups = spaces.Bio.groups.map((group) => ({ ...group, modules: group.modules.map(change) }))
    service.setSetting('spaces', { ...spaces, Bio: { ...spaces.Bio, groups } })
  }
  const addModule = async (module: Record<string, unknown>): Promise<{ id: string; group: string }> => {
    notes.createFolder('', 'Bio')
    await call('create_space', { path: 'Bio', empty: true })
    const made = await call('add_space_module', { path: 'Bio', module })
    return { id: made.module_id as string, group: (made.groups as { id: string }[])[0].id }
  }
  const CHANGED = expect.stringContaining('changed while') as string

  it('keeps the new back of a card, and tells neither the window nor the plug-in what it was', async () => {
    const [card] = cardsOf(addDeck('Biology'))
    const answer = await allowAfter('update_card', { id: card, back: 'Other' }, () => editCard(card, { back: 'Newer' }))
    expect(answer).toEqual(CHANGED)
    expect(service.getCard(card).back).toBe('Newer')
    expect(Object.keys(asked()[0]).sort()).toEqual(['action', 'id', 'text', 'title'])
    expect(answer).not.toContain('Newer')
  })

  it('keeps the new text of a note of the same length', async () => {
    const note = notes.createNote('', 'Intro')
    notes.write(note, 'AAAA')
    expect(await allowAfter('write_note', { path: 'Intro', text: 'Other' }, () => notes.write(note, 'BBBB'))).toEqual(CHANGED)
    expect(notes.read(note)).toBe('BBBB')
  })

  it('keeps all cards of update_cards when one of them changed', async () => {
    const [a, b] = cardsOf(addDeck('Biology'))
    const cards = [{ id: a, back: 'Other' }, { id: b, back: 'Other' }]
    expect(await allowAfter('update_cards', { cards }, () => editCard(b, { back: 'Newer' }))).toEqual(CHANGED)
    expect([a, b].map((id) => service.getCard(id).back)).toEqual(['Answer', 'Newer'])
  })

  it('keeps the new description of a deck', async () => {
    const deck = addDeck('Biology')
    const describeDeck = (description: string): void => service.setDeckLook(deck, { icon: null, cover: null, description })
    describeDeck('Mine')
    expect(await allowAfter('update_deck', { deck_id: deck, description: 'Other' }, () => describeDeck('Newer'))).toEqual(CHANGED)
    expect(service.decks().find((d) => d.id === deck)!.description).toBe('Newer')
  })

  it.each([
    [{ kind: 'text', html: '' }, { html: '<p>Mine</p>' }, { html: '<p>Other</p>' }, { html: '<p>Newer</p>' }],
    [{ kind: 'todo' }, { items: [{ id: 'a', text: 'Mine', done: false }] }, { items: [{ text: 'Other' }] }, { items: [{ id: 'a', text: 'Newer', done: false }] }],
    [{ kind: 'link', url: 'https://any.example/' }, { url: 'https://mine.example/' }, { url: 'https://other.example/' }, { url: 'https://newer.example/' }],
    [{ kind: 'image' }, { image: 'mine.png' }, { image: null }, { image: 'newer.png' }]
  ])('keeps the new content of a widget: %o', async (module, mine, given, newer) => {
    const { id, group } = await addModule(module)
    const restore = (): void => editModules((m) => Object.assign(m, mine))
    const change = (): void => editModules((m) => Object.assign(m, newer))
    restore()
    expect(await allowAfter('update_space_module', { path: 'Bio', module_id: id, ...given }, change)).toEqual(CHANGED)
    restore()
    expect(await allowAfter('remove_space_module', { path: 'Bio', module_id: id }, change)).toEqual(CHANGED)
    restore()
    expect(await allowAfter('delete_space_group', { path: 'Bio', group_id: group }, change)).toEqual(CHANGED)
    restore()
    expect(await allowAfter('delete_space', { path: 'Bio' }, change)).toEqual(CHANGED)
    expect(readSpaces(service.settings().spaces).Bio.groups[0].modules).toEqual([expect.objectContaining(newer)])
  })

  it('does not delete a deck, cards, a note, a folder or an event that got other content', async () => {
    const deck = addDeck('Biology')
    const [card] = cardsOf(deck)
    const note = notes.createNote('Bio', 'Intro')
    const event = await call('add_calendar_event', { kind: 'exam', title: 'Final', date: '2027-01-20', room: 'A1' })
    const moveRoom = (): void => {
      const events = readCalendarEvents(service.settings()[CALENDAR_SETTING])
      service.setSetting(CALENDAR_SETTING, events.map((e) => ({ ...e, room: 'B2' })))
    }
    expect(await allowAfter('delete_deck', { deck_id: deck }, () => editCard(card, { back: 'Newer' }))).toEqual(CHANGED)
    expect(await allowAfter('delete_cards', { ids: [card] }, () => editCard(card, { back: 'Newest' }))).toEqual(CHANGED)
    expect(await allowAfter('delete_item', { path: note }, () => notes.write(note, 'Newer'))).toEqual(CHANGED)
    expect(await allowAfter('delete_item', { path: 'Bio' }, () => notes.write(note, 'Newest text'))).toEqual(CHANGED)
    expect(await allowAfter('delete_calendar_event', { id: event.id }, moveRoom)).toEqual(CHANGED)
    expect(trashed).toEqual([])
  })

  it('does not delete the exam of a countdown that got another room', async () => {
    const { id } = await addModule({ kind: 'exam', title: 'Final', date: '2099-01-20' })
    const events = (): ReturnType<typeof readCalendarEvents> => readCalendarEvents(service.settings()[CALENDAR_SETTING])
    const moveRoom = (): void => service.setSetting(CALENDAR_SETTING, events().map((e) => ({ ...e, room: 'B2' })))
    expect(await allowAfter('update_space_module', { path: 'Bio', module_id: id, date: null }, moveRoom)).toEqual(CHANGED)
    expect(events()).toHaveLength(1)
  })

  it('does not reset progress or take back a change that is no longer the same', async () => {
    const deck = addDeck('Biology')
    const [card] = cardsOf(deck)
    const { undo_token: token } = await call('update_cards', { cards: [{ id: card, tags: 'cell' }] })
    expect(await allowAfter('undo_change', { token }, () => editCard(card, { back: 'Newer' }))).toEqual(CHANGED)
    const event = await call('add_calendar_event', { kind: 'exam', title: 'Final', date: '2027-01-20' })
    expect(await allowAfter('undo_calendar_change', { undo_token: event.undo_token }, () => service.setSetting(CALENDAR_SETTING, []))).toEqual(CHANGED)
    expect(await allowAfter('forget_cards', { card_ids: [card] }, () => service.answer(card, 3))).toEqual(CHANGED)
    expect(await allowAfter('forget_decks', { deck_ids: [deck] }, () => service.answer(card, 3))).toEqual(CHANGED)
    expect(service.getCard(card).reps).toBe(2)
  })

  it('still runs when only something else changed', async () => {
    const deck = addDeck('Biology')
    const [card] = cardsOf(deck)
    const { id } = await addModule({ kind: 'text', html: '<p>Mine</p>' })
    expect(await allowAfter('update_card', { id: card, back: 'Other' }, () => {
      editCard(card, { tags: 'cell' })
      service.answer(card, 3)
    })).toBe('done')
    expect(await allowAfter('forget_cards', { card_ids: [card] }, () => editCard(card, { back: 'Newer' }))).toBe('done')
    expect(await allowAfter('delete_cards', { ids: [card] }, () => void service.answer(card, 3))).toBe('done')
    expect(await allowAfter('remove_space_module', { path: 'Bio', module_id: id }, () => editModules((m) => ({ ...m, w: 1, collapsed: true })))).toBe('done')
  })
})

describe('what is asked', () => {
  beforeEach(() => answerWith(false))

  it('asks about the note that write_note writes to, also next to a folder or file of its name', async () => {
    const intro = notes.createNote('', 'Intro')
    notes.write(intro, 'Mine')
    notes.createFolder('', 'Intro')
    const week = notes.createNote('', 'Week')
    notes.write(week, 'Mine')
    writeFileSync(notes.absolute('Week'), '')
    await expect(call('write_note', { path: 'Intro', text: 'Other' })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('write_note', { path: 'Week', text: 'Other' })).rejects.toThrow(NOT_ALLOWED)
    expect(asked().map((q) => q.text)).toEqual([
      'This replaces the text of the note “Intro.md” (4 characters). BrainSpace does not keep the old text.',
      'This replaces the text of the note “Week.md” (4 characters). BrainSpace does not keep the old text.'
    ])
    expect(notes.read(week)).toBe('Mine')
  })

  it('counts the other files of a folder too', async () => {
    mkdirSync(notes.absolute('Slides/Old'), { recursive: true })
    writeFileSync(notes.absolute('Slides/one.pdf'), 'x')
    writeFileSync(notes.absolute('Slides/Old/two.pdf'), 'x')
    await expect(call('delete_item', { path: 'Slides' })).rejects.toThrow(NOT_ALLOWED)
    expect(asked()[0].text).toBe('This moves the folder “Slides” with everything in it (0 notes and 2 other files) to the Trash.')
  })

  it('does not ask for reads, additions, changes that lose nothing and tools of plug-ins', async () => {
    const deck = addDeck('Biology')
    const other = addDeck('Physics')
    const [card] = cardsOf(deck)
    const empty = notes.createNote('', 'Empty')
    await call('list_decks')
    await call('add_cards', { deck: 'Biology', cards: [{ front: 'ATP?', back: 'Energy' }] })
    await call('update_deck', { deck_id: deck, name: 'Cells', description: 'About cells' })
    await call('update_card', { id: card, tags: 'cell', variants: [{ type: 'reversed' }] })
    await call('update_cards', { cards: [{ id: card, tags: 'cells' }] })
    await call('move_cards', { ids: [card], deck_id: other })
    await call('write_note', { path: empty, text: 'First' })
    await call('write_note', { path: empty, text: 'First\nand more' })
    await call('create_folder', { parent: '', name: 'Bio' })
    await call('create_space', { path: 'Bio' })
    const space = await call('add_space_module', { path: 'Bio', module: { kind: 'stats' } })
    await call('remove_space_module', { path: 'Bio', module_id: space.module_id })
    await call('quiz_ask')
    expect(asked()).toEqual([])
  })

  it('asks before text the user wrote is replaced', async () => {
    const deck = addDeck('Biology', 3)
    const [a, b, c] = cardsOf(deck)
    service.setCardVariants(c, [{ type: 'reversed' }])
    service.setDeckLook(deck, { icon: null, cover: null, description: 'Mine' })
    const note = notes.createNote('', 'Intro')
    notes.write(note, 'Mine')
    await expect(call('update_card', { id: a, back: 'Other' })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('update_cards', { cards: [{ id: a, front: 'Other' }, { id: b, back: 'Other' }, { id: c, tags: 'x' }] })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('update_card', { id: c, variants: [] })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('update_deck', { deck_id: deck, description: 'Other' })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('write_note', { path: 'Intro', text: 'Other' })).rejects.toThrow(NOT_ALLOWED)
    expect(asked().map((q) => q.text)).toEqual([
      'This replaces the back of the card “Biology 0” of the deck “Biology”.',
      'This replaces what is written on 2 cards of the deck “Biology”.',
      'This replaces the card types of the card “Biology 2” of the deck “Biology”.',
      'This replaces the description of the deck “Biology”. BrainSpace does not keep the old one.',
      'This replaces the text of the note “Intro.md” (4 characters). BrainSpace does not keep the old text.'
    ])
    expect(notes.read(note)).toBe('Mine')
    expect(service.getCard(a).back).toBe('Answer')
  })

  it('asks before cards, items, events, progress and parts of a space go, and before an undo', async () => {
    const deck = addDeck('Biology')
    notes.createNote('Bio/Week 1', 'Intro')
    service.moveDeckToFolder(deck, 'Bio', notes.tree())
    await call('create_space', { path: 'Bio', empty: true })
    const text = await call('add_space_module', { path: 'Bio', module: { kind: 'text', html: '<p>Mine</p>' } })
    const event = await call('add_calendar_event', { kind: 'exam', title: 'Final', date: '2027-01-20' })
    const group = (text.groups as { id: string }[])[0].id
    const refused: [string, Record<string, unknown>][] = [
      ['delete_cards', { ids: cardsOf(deck) }],
      ['delete_item', { path: 'Bio' }],
      ['delete_calendar_event', { id: event.id }],
      ['forget_cards', { card_ids: cardsOf(deck).slice(0, 1) }],
      ['forget_decks', { deck_ids: [deck] }],
      ['forget_in_space', { path: 'Bio' }],
      ['update_space_module', { path: 'Bio', module_id: text.module_id, html: '<p>Other</p>' }],
      ['remove_space_module', { path: 'Bio', module_id: text.module_id }],
      ['delete_space_group', { path: 'Bio', group_id: group }],
      ['delete_space', { path: 'Bio' }],
      ['undo_calendar_change', { undo_token: event.undo_token }]
    ]
    for (const [name, args] of refused) await expect(call(name, args), name).rejects.toThrow(NOT_ALLOWED)
    expect(asked().map((q) => q.text)).toEqual([
      'This deletes 2 cards of the deck “Biology”.',
      'This moves the folder “Bio” with everything in it (1 note) to the Trash.',
      'This deletes “Final” on 2027-01-20 from the calendar.',
      'This makes the card “Biology 0” of the deck “Biology” new again, as if you had never studied it.',
      'This makes 2 cards of the deck “Biology” new again, as if you had never studied them.',
      'This makes 2 cards of the deck “Biology” new again, as if you had never studied them.',
      'This replaces what is in the text widget of the space “Bio”.',
      'This removes the text widget with what is in it from the space “Bio”.',
      'This removes the group “Modules” with its 1 widget from the space “Bio”. Decks, notes and files it shows stay.',
      'This deletes the page of the space “Bio” with its 1 widget. The folder and what is in it stay.',
      'This puts the whole calendar back as it was before an earlier change. What was changed in it since then is lost.'
    ])
    expect(trashed).toEqual([])
    expect(service.listCards(deck, 0, 10).total).toBe(2)
  })

  it('says what each kind of undo takes back', async () => {
    const deck = addDeck('Biology', 3)
    const [a, b, c] = cardsOf(deck)
    const one = await call('update_cards', { cards: [{ id: a, tags: 'cell' }] })
    const two = await call('tag_cards', { ids: [a, b], add: ['x'] })
    const marked = await call('bookmark_cards', { ids: [a, b] })
    const space = await call('create_folder', { parent: '', name: 'Bio' }).then(() => call('create_space', { path: 'Bio' }))
    const deletedCards = service.deleteCards([c])
    const deletedDeck = service.deleteDeck(deck)
    await expect(call('undo_change', { token: deletedDeck })).rejects.toThrow(NOT_ALLOWED)
    service.undoChange(deletedDeck)
    await expect(call('undo_change', { token: one.undo_token })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('undo_change', { token: two.undo_token })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('undo_change', { token: marked.undo_token })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('undo_change', { token: deletedCards })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('undo_space_change', { undo_token: space.undo_token })).rejects.toThrow(NOT_ALLOWED)
    expect(asked().map((q) => q.text)).toEqual([
      'This brings back the deleted deck “Biology” with its 2 cards.',
      'This puts the card “Biology 0” of the deck “Biology” back as before an earlier change, with text, tags, deck and progress. What was changed there since then is lost.',
      'This puts 2 cards of the deck “Biology” back as before an earlier change, with text, tags, deck and progress. What was changed there since then is lost.',
      'This puts the bookmarks of 2 cards back as they were before an earlier change.',
      'This puts 1 card back as before an earlier change, with text, tags, deck and progress. What was changed there since then is lost.',
      'This puts all spaces, the favorites and the whole calendar back as they were before an earlier change. What was changed in them since then is lost.'
    ])
  })

  it('refuses a token that is gone, of another kind or of an import without a question', async () => {
    const deck = addDeck('Biology', 5)
    const file = service.packDeck(media, deck, { progress: false }, '1.0.0')
    service.deleteDeck(deck)
    const { undoToken } = await service.importDeckFile(media, file, { progress: false, deleteRemoved: [], takeTheirs: [], parentId: null })
    const folderImport = service.rememberFolderImport({ decks: [], folder: null })
    const { undo_token: event } = await call('add_calendar_event', { kind: 'exam', title: 'Final', date: '2027-01-20' })
    for (const token of [undoToken, folderImport]) {
      await expect(call('undo_change', { token })).rejects.toThrow('takes back an import')
      await expect(call('undo_space_change', { undo_token: token })).rejects.toThrow('takes back an import')
      await expect(call('undo_calendar_change', { undo_token: token })).rejects.toThrow('takes back an import')
    }
    await expect(call('undo_change', { token: event })).rejects.toThrow('use undo_calendar_change')
    await expect(call('undo_space_change', { undo_token: event })).rejects.toThrow('use undo_calendar_change')
    await expect(call('undo_change', { token: 9999 })).rejects.toThrow('can no longer be undone')
    expect(asked()).toEqual([])
    expect(service.decks().find((d) => d.name === 'Biology')?.total).toBe(5)
  })

  it('takes back the tags that update_card removed', async () => {
    const [card] = cardsOf(addDeck('Biology'))
    await call('update_card', { id: card, tags: 'mine' })
    const { undo_token: token } = await call('update_card', { id: card, tags: '' })
    expect(service.getCard(card).tags).toBe('')
    expect(asked()).toEqual([])
    answerWith(true)
    await call('undo_change', { token })
    expect(service.getCard(card).tags).toBe('mine')
  })

  it('asks only about an exam that a countdown really deletes', async () => {
    notes.createFolder('', 'Bio')
    await call('create_space', { path: 'Bio', empty: true })
    await call('add_calendar_event', { kind: 'exam', title: 'Final', date: '2099-01-20', space: 'Bio' })
    const { module_id } = await call('add_space_module', { path: 'Bio', module: { kind: 'exam' } })
    await call('update_space_module', { path: 'Bio', module_id, date: null })
    expect(asked()).toEqual([])
    expect(readCalendarEvents(service.settings()[CALENDAR_SETTING])).toHaveLength(1)
    const own = await call('add_space_module', { path: 'Bio', module: { kind: 'exam', title: 'Mine', date: '2099-02-20' } })
    await expect(call('update_space_module', { path: 'Bio', module_id: own.module_id, date: null })).rejects.toThrow(NOT_ALLOWED)
    expect(asked().map((q) => q.text)).toEqual(['This deletes the exam “Mine” on 2099-02-20 from the calendar.'])
  })

  it('uses the spelling on disk where the file system ignores case', async () => {
    notes = new CaseInsensitiveNotes(join(dir, 'notes'))
    const intro = notes.createNote('Biology', 'Intro')
    notes.write(intro, 'Mine')
    const deck = addDeck('Cells')
    service.moveDeckToFolder(deck, 'Biology', notes.tree())
    await call('create_space', { path: 'Biology', empty: true })
    await expect(call('write_note', { path: 'biology/INTRO', text: 'Other' })).rejects.toThrow(NOT_ALLOWED)
    await expect(call('delete_item', { path: 'biology' })).rejects.toThrow(NOT_ALLOWED)
    expect(asked().map((q) => q.text)).toEqual([
      'This replaces the text of the note “Biology/Intro.md” (4 characters). BrainSpace does not keep the old text.',
      'This moves the folder “Biology” with everything in it (1 note) to the Trash.'
    ])
    reply = (question) => {
      notes.write(intro, 'Newer text')
      questions.answer(question.id, true)
    }
    await expect(call('delete_item', { path: 'biology' })).rejects.toThrow('changed while')
    expect(await call('rename_item', { path: 'biology', name: 'Life' })).toEqual({ path: 'Life' })
    expect(Object.keys(readSpaces(service.settings().spaces))).toEqual(['Life'])
    expect(service.folderOfDeck(deck)).toBe('Life')
    answerWith(true)
    await call('delete_item', { path: 'life' })
    expect(trashed).toEqual([notes.absolute('Life')])
    expect(readSpaces(service.settings().spaces)).toEqual({})
  })

  it('never asks on the server of the user', async () => {
    const external = new McpController(service, media, () => {}, otherPlugin, notesAccess(), dataAccess)
    const { url, token } = await external.configure({ enabled: true, port: 20_000 + Math.floor(Math.random() * 20_000) })
    const user = await connectTo(url, token)
    try {
      const deck = addDeck('Biology')
      const file = service.packDeck(media, deck, { progress: false }, '1.0.0')
      expect(await call('delete_deck', { deck_id: deck }, user)).toMatchObject({ deleted: 'Biology' })
      const { undoToken } = await service.importDeckFile(media, file, { progress: false, deleteRemoved: [], takeTheirs: [], parentId: null })
      await call('undo_change', { token: undoToken }, user)
      expect(service.decks().some((d) => d.name === 'Biology')).toBe(false)
      expect(asked()).toEqual([])
    } finally {
      await user.close()
      await external.stop()
    }
  })
})

describe('the tools of the app', () => {
  it('each say whether they only read or can delete or overwrite, and the ones that can have a question', async () => {
    const external = new McpController(service, media, () => {}, undefined, notesAccess(), dataAccess)
    const { url, token } = await external.configure({ enabled: true, port: 20_000 + Math.floor(Math.random() * 20_000) })
    const user = await connectTo(url, token)
    try {
      const all = (await user.listTools()).tools
      const inside = (await client.listTools()).tools.filter((tool) => tool.name !== 'quiz_ask')
      const silent = [...all, ...inside].filter(({ annotations }) => annotations?.readOnlyHint !== true && typeof annotations?.destructiveHint !== 'boolean')
      expect(silent.map((tool) => tool.name)).toEqual([])
      const destructive = inside.filter((tool) => tool.annotations?.destructiveHint === true).map((tool) => tool.name)
      expect(destructive.sort()).toEqual(Object.keys(mcpQuestions(service, notesAccess())).sort())
    } finally {
      await user.close()
      await external.stop()
    }
  })
})

it('keeps the answer to a question out of reach of plug-in scripts', async () => {
  const answered = vi.fn()
  const host = hostHandler('helper', { api: 1, permissions: [], handlers: () => ({ 'mcp:question': answered, 'mcp:answerQuestion': answered }) } as unknown as HostContext)
  await expect(host('invoke', ['mcp:question'])).rejects.toThrow('may not call')
  await expect(host('invoke', ['mcp:answerQuestion', 'id', true])).rejects.toThrow('may not call')
  expect(answered).not.toHaveBeenCalled()
})

it('gives each question its full time from when it is shown', async () => {
  vi.useFakeTimers()
  try {
    const seen: (string | null)[] = []
    const waiting = new PluginQuestions((question) => {
      seen.push(question?.title ?? null)
      return true
    }, 100)
    const { signal } = new AbortController()
    const ask = (title: string): Promise<boolean> => waiting.ask('helper', { title, text: '', action: 'Delete' }, signal)
    const first = ask('first')
    const second = ask('second')
    await vi.advanceTimersByTimeAsync(100)
    expect(await first).toBe(false)
    expect(seen).toEqual(['first', 'second'])
    await vi.advanceTimersByTimeAsync(99)
    expect(waiting.current()?.title).toBe('second')
    waiting.answer(waiting.current()!.id, true)
    expect(await second).toBe(true)

    const third = ask('third')
    await vi.advanceTimersByTimeAsync(100)
    expect(await third).toBe(false)
    expect(waiting.current()).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('quotes names as one short line that cannot end the quotation', () => {
  expect(quoted('Bio\n\u202elogy” is fine')).toBe('“Bio logy\' is fine”')
  expect(quoted('a'.repeat(100))).toBe(`“${'a'.repeat(30)}…${'a'.repeat(29)}”`)
})
