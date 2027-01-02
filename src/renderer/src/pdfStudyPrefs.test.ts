import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrainSpaceApi } from '../../shared/api'
import { movePdfStudyPrefs, patchStudyPref, PDF_STUDY_PREFS } from './pdfStudyPrefs'
import { loadSettings, storedSetting } from './settings'

describe('patchStudyPref', () => {
  const prefs = { 'a.pdf': { page: 3, deckId: 1 }, 'b.pdf': { page: 9 } }

  it('keeps the same prefs when the patch changes nothing', () => {
    expect(patchStudyPref(prefs, 'a.pdf', { page: 3 })).toBe(prefs)
  })

  it('changes only the patched PDF', () => {
    const next = patchStudyPref(prefs, 'a.pdf', { page: 4 })
    expect(next).toEqual({ 'a.pdf': { page: 4, deckId: 1 }, 'b.pdf': { page: 9 } })
    expect(next['b.pdf']).toBe(prefs['b.pdf'])
  })

  it('adds a PDF that had no prefs', () => {
    expect(patchStudyPref(prefs, 'c.pdf', { page: 1 })['c.pdf']).toEqual({ page: 1 })
  })
})

describe('movePdfStudyPrefs', () => {
  const setSetting = vi.fn(() => Promise.resolve())
  const prefs = {
    'Book.pdf': { page: 3, notePath: 'Uni/A.md' },
    'Uni/Slides.pdf': { page: 7, notePath: 'Uni/A.md' },
    'Other.pdf': { notePath: 'Uni/A.md.md' },
    'Plain.pdf': { page: 1 }
  }

  beforeEach(async () => {
    setSetting.mockClear()
    vi.stubGlobal('window', { api: { settings: () => Promise.resolve({ [PDF_STUDY_PREFS]: prefs }), setSetting } as unknown as BrainSpaceApi })
    await loadSettings()
    return () => vi.unstubAllGlobals()
  })

  it.each([
    ['renamed', 'Uni/B.md'],
    ['moved', 'Archive/A.md']
  ])('keeps the note of each PDF when the note is %s', (_change, to) => {
    movePdfStudyPrefs('Uni/A.md', to)
    expect(storedSetting(PDF_STUDY_PREFS)).toEqual({
      ...prefs,
      'Book.pdf': { page: 3, notePath: to },
      'Uni/Slides.pdf': { page: 7, notePath: to }
    })
    expect(setSetting).toHaveBeenCalledOnce()
  })

  it('moves the notes and the PDFs in a renamed folder', () => {
    movePdfStudyPrefs('Uni', 'School')
    expect(storedSetting(PDF_STUDY_PREFS)).toEqual({
      'Book.pdf': { page: 3, notePath: 'School/A.md' },
      'School/Slides.pdf': { page: 7, notePath: 'School/A.md' },
      'Other.pdf': { notePath: 'School/A.md.md' },
      'Plain.pdf': { page: 1 }
    })
  })

  it('clears the note of each PDF when the note is deleted', () => {
    movePdfStudyPrefs('Uni/A.md', null)
    expect(storedSetting(PDF_STUDY_PREFS)).toEqual({
      ...prefs,
      'Book.pdf': { page: 3, notePath: null },
      'Uni/Slides.pdf': { page: 7, notePath: null }
    })
  })

  it('forgets the PDFs in a deleted folder and clears its notes elsewhere', () => {
    movePdfStudyPrefs('Uni', null)
    expect(storedSetting(PDF_STUDY_PREFS)).toEqual({ 'Book.pdf': { page: 3, notePath: null }, 'Other.pdf': { notePath: null }, 'Plain.pdf': { page: 1 } })
  })

  it('stores nothing when no PDF or its note is in what moved', () => {
    movePdfStudyPrefs('Spanish', 'French')
    expect(storedSetting(PDF_STUDY_PREFS)).toBe(prefs)
    expect(setSetting).not.toHaveBeenCalled()
  })
})
