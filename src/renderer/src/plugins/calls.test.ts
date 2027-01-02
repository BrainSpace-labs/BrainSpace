import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrainSpaceApi, Heatmap, StudySession } from '../../../shared/api'
import { applyCalendarChange, type CalendarChange, type CalendarEvent } from '../../../shared/calendar'
import { updateCalendar } from '../calendarStore'
import { loadSettings, storedSetting, updateSetting } from '../settings'
import { pluginCallsOf } from './calls'

const session = { item: null, counts: { new: 0, learning: 0, review: 0 }, nextLearningAt: null, showQuestionWithAnswer: false } as StudySession
const heatmap = { days: [] } as unknown as Heatmap
const exam: CalendarEvent = { id: 'final', kind: 'exam', title: 'Final', date: '2027-02-03', time: '09:30', room: '', space: 'Uni/Math' }

function fakeApp(settings: Record<string, unknown> = {}) {
  return {
    mediaBase: vi.fn(() => Promise.resolve('http://127.0.0.1:1/token')),
    study: vi.fn(() => Promise.resolve(session)),
    answer: vi.fn(() => Promise.resolve({ reviewId: 7, leech: true, suspended: false })),
    heatmap: vi.fn(() => Promise.resolve(heatmap)),
    setDeckLook: vi.fn(() => Promise.resolve()),
    moveDeckToFolder: vi.fn(() => Promise.resolve()),
    saveImage: vi.fn(() => Promise.resolve('card.png')),
    openExternal: vi.fn(() => Promise.resolve()),
    noteTree: vi.fn(() => Promise.resolve([{ kind: 'folder', path: 'Uni', name: 'Uni', children: [] }])),
    saveNoteFile: vi.fn(() => Promise.resolve('Uni/sheet.pdf')),
    saveNoteImage: vi.fn(() => Promise.resolve('img.png')),
    openNoteFile: vi.fn(() => Promise.resolve()),
    settings: vi.fn(() => Promise.resolve(settings)),
    changeCalendarEvents: vi.fn(() => Promise.resolve())
  }
}

const callsWith = (settings?: Record<string, unknown>) => {
  const app = fakeApp(settings)
  return { app, calls: pluginCallsOf(app as unknown as BrainSpaceApi) }
}

afterEach(() => vi.unstubAllGlobals())

describe('the calls a window module gets', () => {
  it('reach the matching function of the app with their arguments, and return its answer', async () => {
    const { app, calls } = callsWith()
    const look = { icon: '🧬', cover: null, description: 'Cells' }
    const data = new Uint8Array([1, 2])
    const file = new Blob(['pdf'])

    expect(await calls.mediaBase()).toBe('http://127.0.0.1:1/token')
    expect(await calls.study(4)).toBe(session)
    expect(app.study).toHaveBeenCalledWith(4)
    expect(await calls.answer(9, 3, 1200)).toEqual({ reviewId: 7, leech: true, suspended: false })
    expect(app.answer).toHaveBeenCalledWith(9, 3, 1200)
    expect(await calls.heatmap([1, 2])).toBe(heatmap)
    expect(app.heatmap).toHaveBeenCalledWith([1, 2])
    await calls.setDeckLook(4, look)
    expect(app.setDeckLook).toHaveBeenCalledWith(4, look)
    await calls.moveDeckToFolder(4, null)
    expect(app.moveDeckToFolder).toHaveBeenCalledWith(4, null)
    expect(await calls.saveImage('card.png', data)).toBe('card.png')
    expect(app.saveImage).toHaveBeenCalledWith('card.png', data)
    expect(await calls.noteTree()).toEqual([{ kind: 'folder', path: 'Uni', name: 'Uni', children: [] }])
    expect(await calls.saveNoteFile('Uni', 'sheet.pdf', file)).toBe('Uni/sheet.pdf')
    expect(app.saveNoteFile).toHaveBeenCalledWith('Uni', 'sheet.pdf', file)
    expect(await calls.saveNoteImage('Uni/a.md', 'image/png', 'AAAA')).toBe('img.png')
    expect(app.saveNoteImage).toHaveBeenCalledWith('Uni/a.md', 'image/png', 'AAAA')
    await calls.openNoteFile('Uni/sheet.pdf')
    expect(app.openNoteFile).toHaveBeenCalledWith('Uni/sheet.pdf')
  })

  it('open only web addresses outside the app', async () => {
    const { app, calls } = callsWith()
    await calls.openExternal('https://example.org/course?id=3')
    await calls.openExternal('http://example.org')
    expect(app.openExternal.mock.calls).toEqual([['https://example.org/course?id=3'], ['http://example.org']])
    for (const url of ['file:///etc/hosts', 'javascript:alert(1)', 'mailto:a@example.org', 'rubbish', '', 'example.org']) {
      await expect(calls.openExternal(url)).rejects.toThrow('web address (http or https)')
    }
    expect(app.openExternal).toHaveBeenCalledTimes(2)
  })

  it('open only files of a known document type', async () => {
    const { app, calls } = callsWith()
    const opened = ['Uni/sheet.pdf', 'Uni/Essay.DOCX', 'Uni/setup.exe.pdf', 'v1.2/notes.txt', 'photo.jpeg', 'talk.mp3', 'lecture.mp4']
    for (const path of opened) await calls.openNoteFile(path)
    expect(app.openNoteFile.mock.calls).toEqual(opened.map((path) => [path]))
    const refused = [
      'run.bat', 'run.BAT', 'tool.jar', 'setup.exe', 'setup.msi', 'run.sh', 'run.command', 'Tool.app', 'app.desktop', 'link.lnk', 'link.url', 'script.js', 'script.ps1',
      'page.html', 'drawing.svg', 'macro.docm', 'macro.xlsm', 'old.doc', 'files.zip',
      'sheet.pdf.bat', 'run.bat.', 'run.bat ', 'sheet.pdf.', 'sheet.pdf ', 'sheet.pdf/', 'sheet.pdf/run', 'Makefile', 'pdf', 'Uni', ''
    ]
    for (const path of refused) await expect(calls.openNoteFile(path), path).rejects.toThrow('may only open documents')
    expect(app.openNoteFile).toHaveBeenCalledTimes(opened.length)
  })

  it('give the spaces with their groups and modules, as far as a plug-in needs them', async () => {
    const space = {
      color: 'plain',
      pattern: 'none',
      groups: [
        {
          id: 'g1',
          title: 'Moodle',
          collapsed: false,
          modules: [
            { id: 'm1', kind: 'plugin', pluginId: 'moodle', blockId: 'deadlines', w: 2, collapsed: false },
            { id: 'm2', kind: 'deck', deckId: 3, w: 1, collapsed: false }
          ]
        }
      ]
    }
    const { calls } = callsWith({ spaces: { 'Uni/Math': space } })
    expect(await calls.spaces()).toEqual({
      'Uni/Math': { groups: [{ modules: [{ kind: 'plugin', pluginId: 'moodle', blockId: 'deadlines' }, { kind: 'deck' }] }] }
    })
  })

  it('give the calendar entries, and only the readable ones', async () => {
    const { calls } = callsWith({ calendar: [exam, { id: 'bad', kind: 'exam', title: 'Bad', date: '2027-02-30', time: null }] })
    expect(await calls.calendarEntries()).toEqual([exam])
  })

  it('pass a calendar change on to the app, which checks it', async () => {
    const { app, calls } = callsWith()
    const change = { upsert: [exam], remove: ['old'] }
    await calls.changeCalendarEntries(change)
    expect(app.changeCalendarEvents).toHaveBeenCalledWith(change)
  })

  it('let a later calendar edit by the user keep what a plug-in changed', async () => {
    const own = { ...exam, id: 'own' }
    const fromPlugin = { ...exam, id: 'plugin' }
    const fromUser = { ...exam, id: 'user' }
    const stored: Record<string, unknown> = { calendar: [own] }
    const app = {
      settings: () => Promise.resolve({ ...stored }),
      setSetting: (key: string, value: unknown) => {
        stored[key] = value
        return Promise.resolve()
      },
      changeCalendarEvents: async (change: CalendarChange) => {
        await Promise.resolve()
        stored.calendar = applyCalendarChange(stored.calendar, change)
      }
    }
    vi.stubGlobal('window', { api: app })
    await loadSettings()
    await pluginCallsOf(app as unknown as BrainSpaceApi).changeCalendarEntries({ upsert: [fromPlugin], remove: [] })
    updateCalendar((events) => [...events, fromUser])
    expect(stored.calendar).toEqual([own, fromPlugin, fromUser])
  })

  describe('while the calendar is read again after a change', () => {
    const own = { ...exam, id: 'own' }
    const fromPlugin = { ...exam, id: 'plugin' }
    const fromUser = { ...exam, id: 'user' }
    const readList = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : [])

    async function changeWithDelayedAnswer() {
      const stored: Record<string, unknown> = { calendar: [own], dashboard: ['old'] }
      const answers: (() => void)[] = []
      let delayed = false
      const app = {
        settings: () => {
          const answer = { ...stored }
          return delayed ? new Promise((resolve) => answers.push(() => resolve(answer))) : Promise.resolve(answer)
        },
        setSetting: (key: string, value: unknown) => {
          stored[key] = value
          return Promise.resolve()
        },
        changeCalendarEvents: (change: CalendarChange) => {
          stored.calendar = applyCalendarChange(stored.calendar, change)
          return Promise.resolve()
        }
      }
      vi.stubGlobal('window', { api: app })
      await loadSettings()
      delayed = true
      const changed = pluginCallsOf(app as unknown as BrainSpaceApi).changeCalendarEntries({ upsert: [fromPlugin], remove: [] })
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      const answerAll = async () => {
        delayed = false
        answers.forEach((answer) => answer())
        await changed
      }
      return { stored, answerAll }
    }

    it('keep another setting the user changed meanwhile', async () => {
      const { stored, answerAll } = await changeWithDelayedAnswer()
      updateSetting('dashboard', readList, () => ['new'])
      await answerAll()
      expect(storedSetting('dashboard')).toEqual(['new'])
      expect(storedSetting('calendar')).toEqual([own, fromPlugin])
      updateSetting('dashboard', readList, (now) => [...now, 'more'])
      expect(stored.dashboard).toEqual(['new', 'more'])
    })

    it('keep a calendar edit the user made meanwhile', async () => {
      const { stored, answerAll } = await changeWithDelayedAnswer()
      updateCalendar((events) => [...events, fromUser])
      await answerAll()
      expect(storedSetting('calendar')).toEqual([own, fromUser])
      expect(stored.calendar).toEqual([own, fromUser])
    })
  })
})
