import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import type { CardRecord, DeckInfo } from '../shared/api'
import { CALENDAR_SETTING, readCalendarEvents, repeats, toLocalDate } from '../shared/calendar'
import { toEditorHtml } from '../shared/cardHtml'
import { normalizeVariant, parseVariants, plainText } from '../shared/cardTypes'
import { isOwnExam, shownExam } from '../shared/exam'
import { webAddress } from '../shared/links'
import { allNotes, isWithin } from '../shared/notes'
import { readSpaces, type Space, type SpaceGroup, type SpaceModule } from '../shared/spaces'
import { decksInScope, existingItem, noteAt, spaceIn, type NotesAccess } from './mcpSpaces'
import { checkUndo, type UndoKind } from './mcpUndo'
import { quoted } from './pluginQuestions'
import type { Service } from './service'

export interface ToolQuestion {
  wants: string
  text: string
  action: string
  current: string
}

type Ask = (args: never) => ToolQuestion | null

interface CardFields {
  front?: unknown
  back?: unknown
  variants?: unknown
}

interface ModuleFields {
  html?: string
  url?: string
  items?: { text: string }[]
  image?: string | null
  date?: string | null
}

const NAMES_SHOWN = 3

const hashOf = (content: unknown): string => createHash('sha256').update(JSON.stringify([content])).digest('hex')

const counted = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

const joined = (parts: string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

function decksNamed(paths: string[]): string {
  const names = [...new Set(paths)]
  if (names.length === 1) return `the deck ${quoted(names[0])}`
  if (names.length <= NAMES_SHOWN) return `the decks ${joined(names.map(quoted))}`
  return `${names.length} decks, among them ${joined(names.slice(0, NAMES_SHOWN).map(quoted))}`
}

function cardsNamed(cards: CardRecord[]): string {
  const decks = decksNamed(cards.map((card) => card.deckName))
  if (cards.length > 1) return `${cards.length} cards of ${decks}`
  const front = plainText(cards[0].front)
  return front ? `the card ${quoted(front)} of ${decks}` : `a card without text of ${decks}`
}

function losesVariants(card: CardRecord, given: unknown): boolean {
  if (given === undefined || card.variants.length === 0) return false
  if (!Array.isArray(given)) return true
  try {
    const next = new Set(parseVariants(given.map(normalizeVariant)).map((variant) => JSON.stringify(variant)))
    return card.variants.some((variant) => !next.has(JSON.stringify(variant)))
  } catch {
    return true
  }
}

function replacedParts(card: CardRecord, { front, back, variants }: CardFields): Record<string, unknown> {
  const differs = (now: string, given: unknown): boolean => typeof given === 'string' && now !== '' && toEditorHtml(given) !== now
  return {
    ...(differs(card.front, front) && { front: card.front }),
    ...(differs(card.back, back) && { back: card.back }),
    ...(losesVariants(card, variants) && { 'card types': card.variants })
  }
}

const writtenOn = (cards: CardRecord[]): unknown => cards.map(({ id, front, back, tags, variants }) => ({ id, front, back, tags, variants }))
const progressOf = (cards: CardRecord[]): unknown => cards.map(({ id, kind, due, reps, lapses }) => ({ id, kind, due, reps, lapses }))

const MODULE_NAMES: Partial<Record<SpaceModule['kind'], string>> = { text: 'text', todo: 'to-do list', link: 'link', image: 'image', exam: 'exam countdown' }

function holdsContent(module: SpaceModule): boolean {
  if (module.kind === 'text') return module.html.trim() !== ''
  if (module.kind === 'todo') return module.items.length > 0
  if (module.kind === 'image') return module.image !== null
  return module.kind === 'link'
}

function replaceableContent(module: SpaceModule): unknown {
  if (module.kind === 'text') return module.html
  if (module.kind === 'todo') return module.items
  if (module.kind === 'image') return module.image
  return module.kind === 'link' ? module.url : null
}

const withoutLayout = ({ w: _w, collapsed: _collapsed, ...content }: SpaceModule): unknown => content
const contentOfGroups = (groups: SpaceGroup[]): unknown => groups.map(({ title, modules }) => ({ title, modules: modules.map(withoutLayout) }))

function losesContent(module: SpaceModule, given: ModuleFields): boolean {
  if (!holdsContent(module)) return false
  if (module.kind === 'text') return given.html !== undefined && given.html !== module.html
  if (module.kind === 'todo') return given.items !== undefined && module.items.some((item) => !given.items!.some((next) => next.text === item.text))
  if (module.kind === 'image') return given.image !== undefined && given.image !== module.image
  return module.kind === 'link' && given.url !== undefined && webAddress(given.url)?.href !== module.url
}

const moduleOf = (space: Space, id: string): SpaceModule | undefined => space.groups.flatMap((group) => group.modules).find((module) => module.id === id)

const takingBack = (service: Service, kind: UndoKind, textOf: (token: number) => string) => ({ token, undo_token }: { token?: number; undo_token?: number }): ToolQuestion => {
  const given = (token ?? undo_token)!
  if (service.takesBackImport(given)) throw new Error('This token takes back an import, which only the user can do in BrainSpace')
  checkUndo(service, kind, given)
  return { wants: 'take back an earlier change', text: textOf(given), action: 'Take back', current: hashOf(service.replacedByUndo(given)) }
}

function cardQuestions(service: Service): Record<string, Ask> {
  const cardsWith = (ids: number[]): CardRecord[] => {
    const wanted = new Set(ids)
    return service.cardsForExport(null).filter((card) => wanted.has(card.id))
  }
  const forgetting = (cards: CardRecord[]): ToolQuestion | null =>
    cards.length === 0
      ? null
      : {
          wants: 'reset your progress',
          text: `This makes ${cardsNamed(cards)} new again, as if you had never studied ${cards.length === 1 ? 'it' : 'them'}.`,
          action: 'Reset',
          current: hashOf(progressOf(cards))
        }
  const forgettingDecks = (decks: DeckInfo[]): ToolQuestion | null => forgetting(cardsWith(decks.flatMap((deck) => service.cardsForExport(deck.id).map((card) => card.id))))
  const cardsTakenBack = (token: number): string => {
    const { ids, deck, onlyBookmarks } = service.cardsOfUndo(token)
    const count = counted(ids.length, 'card')
    if (deck !== undefined) return `This brings back the deleted deck ${quoted(deck)} with its ${count}.`
    if (onlyBookmarks) return `This puts the bookmarks of ${count} back as they were before an earlier change.`
    const cards = cardsWith(ids)
    const named = cards.length > 0 && cards.length === ids.length ? cardsNamed(cards) : count
    return `This puts ${named} back as before an earlier change, with text, tags, deck and progress. What was changed there since then is lost.`
  }

  return {
    delete_deck: ({ deck_id }: { deck_id: number }) => {
      const deck = service.decks().find((d) => d.id === deck_id)
      if (!deck) return null
      const current = hashOf([deck.description, writtenOn(service.cardsForExport(deck_id))])
      return { wants: 'delete a deck', text: `This deletes ${decksNamed([deck.path])} with its ${counted(deck.total, 'card')}.`, action: 'Delete', current }
    },
    update_deck: ({ deck_id, description }: { deck_id: number; description?: string }) => {
      const deck = service.decks().find((d) => d.id === deck_id)
      if (!deck?.description || description === undefined || description === deck.description) return null
      return { wants: 'replace the description of a deck', text: `This replaces the description of ${decksNamed([deck.path])}. BrainSpace does not keep the old one.`, action: 'Replace', current: hashOf(deck.description) }
    },
    delete_cards: ({ ids }: { ids: number[] }) => {
      const cards = cardsWith(ids)
      return cards.length === 0 ? null : { wants: cards.length === 1 ? 'delete a card' : 'delete cards', text: `This deletes ${cardsNamed(cards)}.`, action: 'Delete', current: hashOf(writtenOn(cards)) }
    },
    update_card: ({ id, ...given }: CardFields & { id: number }) => {
      const card = service.getCard(id)
      const replaced = replacedParts(card, given)
      const parts = Object.keys(replaced)
      if (parts.length === 0) return null
      return { wants: 'change a card', text: `This replaces the ${joined(parts)} of ${cardsNamed([card])}.`, action: 'Replace', current: hashOf(replaced) }
    },
    update_cards: ({ cards: entries }: { cards: unknown[] }) => {
      const given = entries.filter((entry): entry is CardFields & { id: number } => typeof (entry as { id?: unknown } | null)?.id === 'number')
      const cards = new Map(cardsWith(given.map((entry) => entry.id)).map((card) => [card.id, card]))
      const replaced = given.flatMap((entry) => {
        const parts = cards.has(entry.id) ? replacedParts(cards.get(entry.id)!, entry) : {}
        return Object.keys(parts).length > 0 ? [{ id: entry.id, parts }] : []
      })
      if (replaced.length === 0) return null
      const ids = new Set(replaced.map(({ id }) => id))
      return { wants: 'change cards', text: `This replaces what is written on ${cardsNamed([...ids].map((id) => cards.get(id)!))}.`, action: 'Replace', current: hashOf(replaced) }
    },
    forget_cards: ({ card_ids }: { card_ids: number[] }) => forgetting(cardsWith(card_ids)),
    forget_decks: ({ deck_ids }: { deck_ids: number[] }) => forgettingDecks(service.decks().filter((deck) => deck_ids.includes(deck.id))),
    delete_calendar_event: ({ id, only_date }: { id: string; only_date?: string }) => {
      const event = readCalendarEvents(service.settings()[CALENDAR_SETTING]).find((e) => e.id === id)
      if (!event) return null
      const weekly = repeats(event)
      const which = weekly && only_date ? `the day ${quoted(only_date)} of the weekly event ${quoted(event.title)}` : weekly ? `every week of ${quoted(event.title)}` : `${quoted(event.title)} on ${event.date}`
      return { wants: 'delete a calendar event', text: `This deletes ${which} from the calendar.`, action: 'Delete', current: hashOf(event) }
    },
    undo_change: takingBack(service, 'cards', cardsTakenBack),
    undo_calendar_change: takingBack(service, 'calendar', () => 'This puts the whole calendar back as it was before an earlier change. What was changed in it since then is lost.')
  }
}

function spaceQuestions(service: Service, access: NotesAccess, forgetDecks: (ids: number[]) => ToolQuestion | null): Record<string, Ask> {
  return {
    write_note: ({ path, text }: { path: string; text: string }) => {
      const notes = access.notes()
      const note = noteAt(notes, path)
      const now = notes.read(note)
      if (now.trim() === '' || text.includes(now)) return null
      return { wants: 'replace the text of a note', text: `This replaces the text of the note ${quoted(note)} (${counted(now.length, 'character')}). BrainSpace does not keep the old text.`, action: 'Replace', current: hashOf(now) }
    },
    delete_item: ({ path }: { path: string }) => {
      const notes = access.notes()
      const item = existingItem(notes, path)
      const versionOf = (file: string): unknown => {
        const { size, mtimeMs } = statSync(notes.absolute(file))
        return [file, size, mtimeMs]
      }
      if (!statSync(notes.absolute(item)).isDirectory()) return { wants: 'delete a file', text: `This moves ${quoted(item)} to the Trash.`, action: 'Delete', current: hashOf(versionOf(item)) }
      const inside = allNotes(notes.tree()).filter((note) => isWithin(note.path, item))
      const files = notes.files(item)
      const contents = files.length === 0 ? counted(inside.length, 'note') : `${counted(inside.length, 'note')} and ${counted(files.length, 'other file')}`
      const pages = Object.entries(readSpaces(service.settings().spaces)).filter(([path]) => isWithin(path, item))
      return {
        wants: 'delete a folder',
        text: `This moves the folder ${quoted(item)} with everything in it (${contents}) to the Trash.`,
        action: 'Delete',
        current: hashOf([[...inside, ...files].map(({ path }) => versionOf(path)), pages.map(([path, { groups }]) => [path, contentOfGroups(groups)])])
      }
    },
    delete_space: ({ path }: { path: string }) => {
      const { groups } = spaceIn(service, path)
      const widgets = groups.flatMap((group) => group.modules).length
      return { wants: 'delete the page of a space', text: `This deletes the page of the space ${quoted(path)} with its ${counted(widgets, 'widget')}. The folder and what is in it stay.`, action: 'Delete', current: hashOf(contentOfGroups(groups)) }
    },
    delete_space_group: ({ path, group_id }: { path: string; group_id: string }) => {
      const group = spaceIn(service, path).groups.find((g) => g.id === group_id)
      if (!group || group.modules.length === 0) return null
      return {
        wants: 'remove a group from a space',
        text: `This removes the group ${quoted(group.title)} with its ${counted(group.modules.length, 'widget')} from the space ${quoted(path)}. Decks, notes and files it shows stay.`,
        action: 'Remove',
        current: hashOf(contentOfGroups([group]))
      }
    },
    remove_space_module: ({ path, module_id }: { path: string; module_id: string }) => {
      const module = moduleOf(spaceIn(service, path), module_id)
      if (!module || !holdsContent(module)) return null
      return { wants: 'remove a widget from a space', text: `This removes the ${MODULE_NAMES[module.kind]} widget with what is in it from the space ${quoted(path)}.`, action: 'Remove', current: hashOf(withoutLayout(module)) }
    },
    update_space_module: ({ path, module_id, ...given }: ModuleFields & { path: string; module_id: string }) => {
      const module = moduleOf(spaceIn(service, path), module_id)
      if (!module) return null
      if (module.kind === 'exam' && given.date === null) {
        const exam = shownExam(module, path, readCalendarEvents(service.settings()[CALENDAR_SETTING]), toLocalDate(new Date()))
        return exam?.inCalendar && isOwnExam(exam.event, module, path) ? { wants: 'delete an exam', text: `This deletes the exam ${quoted(exam.event.title)} on ${exam.event.date} from the calendar.`, action: 'Delete', current: hashOf(exam.event) } : null
      }
      if (!losesContent(module, given)) return null
      return { wants: 'change a widget of a space', text: `This replaces what is in the ${MODULE_NAMES[module.kind]} widget of the space ${quoted(path)}.`, action: 'Replace', current: hashOf(replaceableContent(module)) }
    },
    forget_in_space: ({ path, group_id }: { path: string; group_id?: string }) => forgetDecks(decksInScope(service, access.notes(), path, group_id).map((deck) => deck.id)),
    undo_space_change: takingBack(service, 'spaces', () => 'This puts all spaces, the favorites and the whole calendar back as they were before an earlier change. What was changed in them since then is lost.')
  }
}

export function mcpQuestions(service: Service, access?: NotesAccess): Record<string, Ask> {
  const cards = cardQuestions(service)
  if (!access) return cards
  return { ...cards, ...spaceQuestions(service, access, (deck_ids) => cards.forget_decks({ deck_ids } as never)) }
}
