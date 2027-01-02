import { isWithin, movedPath } from '../../shared/notes'
import type { PdfLayout, PdfZoom } from './pdfDocumentViewer'
import { updateSetting } from './settings'

/** Where the user left off in each PDF, by its path. */
export const PDF_STUDY_PREFS = 'pdfStudyPrefs'

export interface PdfStudyPref {
  page?: number
  notePath?: string | null
  deckId?: number | null
  tags?: string
  zoom?: PdfZoom
  layout?: PdfLayout
}

export const readStudyPrefs = (stored: unknown): Record<string, PdfStudyPref> =>
  stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, PdfStudyPref>) : {}

export function patchStudyPref(
  prefs: Record<string, PdfStudyPref>,
  path: string,
  patch: Partial<PdfStudyPref>
): Record<string, PdfStudyPref> {
  const pref = prefs[path] ?? {}
  const changes = (Object.keys(patch) as (keyof PdfStudyPref)[]).some((field) => pref[field] !== patch[field])
  return changes ? { ...prefs, [path]: { ...pref, ...patch } } : prefs
}

const withMovedNote = (pref: PdfStudyPref, from: string, to: string | null): PdfStudyPref =>
  pref.notePath && isWithin(pref.notePath, from) ? { ...pref, notePath: to === null ? null : movedPath(pref.notePath, from, to) } : pref

/** Keeps each PDF's place when it or its folder is moved or renamed (`to`), and forgets it when trashed (`to` null). */
export function movePdfStudyPrefs(from: string, to: string | null): void {
  updateSetting(PDF_STUDY_PREFS, readStudyPrefs, (prefs) =>
    !Object.entries(prefs).some(([path, pref]) => isWithin(path, from) || withMovedNote(pref, from, to) !== pref)
      ? prefs
      : Object.fromEntries(
          Object.entries(prefs).flatMap(([path, pref]) =>
            to === null && isWithin(path, from) ? [] : [[to === null ? path : movedPath(path, from, to), withMovedNote(pref, from, to)]]
          )
        )
  )
}
