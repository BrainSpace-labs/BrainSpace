import type { BrainSpaceApi } from '../../../shared/api'
import { CALENDAR_SETTING, readCalendarEvents } from '../../../shared/calendar'
import type { PluginCalls, PluginSpace } from '../../../shared/pluginUi'
import { readSpaces } from '../../../shared/spaces'
import { openWithType } from '../openWith'
import { reloadSetting } from '../settings'

const DOCUMENT_TYPES = new Set([
  ...['.pdf', '.docx', '.xlsx', '.pptx', '.pages', '.numbers', '.key'],
  ...['.txt', '.md', '.rtf', '.csv'],
  ...['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic'],
  ...['.mp3', '.m4a', '.wav', '.ogg', '.flac'],
  ...['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi']
])

function isWebAddress(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function webAddress(url: string): string {
  if (!isWebAddress(url)) throw new Error(`A plug-in may only open a web address (http or https), not ${JSON.stringify(url)}`)
  return url
}

function documentPath(path: string): string {
  if (!DOCUMENT_TYPES.has(openWithType(path, false))) throw new Error(`A plug-in may only open documents, text, images, audio and video, not ${JSON.stringify(path)}`)
  return path
}

function spacesOf(stored: unknown): Record<string, PluginSpace> {
  return Object.fromEntries(
    Object.entries(readSpaces(stored)).map(([path, space]) => [
      path,
      {
        groups: space.groups.map((group) => ({
          modules: group.modules.map((module) => (module.kind === 'plugin' ? { kind: module.kind, pluginId: module.pluginId, blockId: module.blockId } : { kind: module.kind }))
        }))
      }
    ])
  )
}

export function pluginCallsOf(app: BrainSpaceApi): PluginCalls {
  return {
    mediaBase: () => app.mediaBase(),
    study: (deckId) => app.study(deckId),
    answer: (cardId, rating, takenMs) => app.answer(cardId, rating, takenMs),
    heatmap: (deckIds) => app.heatmap(deckIds),
    setDeckLook: (deckId, look) => app.setDeckLook(deckId, look),
    moveDeckToFolder: (deckId, folder) => app.moveDeckToFolder(deckId, folder),
    saveImage: (name, data) => app.saveImage(name, data),
    openExternal: async (url) => app.openExternal(webAddress(url)),
    noteTree: () => app.noteTree(),
    saveNoteFile: (folder, name, file) => app.saveNoteFile(folder, name, file),
    saveNoteImage: (path, mediaType, base64) => app.saveNoteImage(path, mediaType, base64),
    openNoteFile: async (path) => app.openNoteFile(documentPath(path)),
    spaces: async () => spacesOf((await app.settings()).spaces),
    calendarEntries: async () => readCalendarEvents((await app.settings())[CALENDAR_SETTING]),
    changeCalendarEntries: async (change) => {
      await app.changeCalendarEvents(change)
      await reloadSetting(CALENDAR_SETTING)
    }
  }
}
