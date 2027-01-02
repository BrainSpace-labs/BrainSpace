import { CALENDAR_SETTING, readCalendarEvents, relocateCalendar } from '../shared/calendar'
import { isWithin, movedPath } from '../shared/notes'
import { SHARED_SPACES_SETTING } from '../shared/sharedSpaces'
import { readSpaces, relocateSpaces } from '../shared/spaces'
import type { Service } from './service'

export const SYNCED_SETTINGS = ['deckFolders', 'folderLimits', 'favoriteSpaces', 'spaceDefaults', CALENDAR_SETTING, 'spaces', SHARED_SPACES_SETTING]

export function relocatePlaces(service: Service, from: string, to: string): void {
  service.relocateDeckFolders(from, to)
  service.relocatePdfRefs(from, to)
  const { spaces, favoriteSpaces, [CALENDAR_SETTING]: calendar } = service.settings()
  if (spaces !== undefined) service.setSetting('spaces', relocateSpaces(readSpaces(spaces), from, to))
  if (Array.isArray(favoriteSpaces)) service.setSetting('favoriteSpaces', favoriteSpaces.map((path: unknown) => (typeof path === 'string' && isWithin(path, from) ? movedPath(path, from, to) : path)))
  if (calendar !== undefined) service.setSetting(CALENDAR_SETTING, relocateCalendar(readCalendarEvents(calendar), from, to))
}
