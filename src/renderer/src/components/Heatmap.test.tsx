// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computeHeatmap } from '../../../main/stats'
import { Heatmap } from './Heatmap'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
const notify = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

async function open(now: Date, answers: Date[]): Promise<void> {
  vi.setSystemTime(now)
  const rows = answers.map((answer) => ({ reviewedAt: answer.getTime(), takenMs: 5_000 }))
  window.api = { heatmap: () => Promise.resolve(computeHeatmap(rows, now.getTime(), 4)) } as unknown as typeof window.api
  act(() => root.render(<Heatmap deckId={null} version={0} notify={notify} />))
  await act(() => Promise.resolve())
}

const label = (date: Date): string => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(date)
const highlighted = (): string[] => [...host.querySelectorAll<HTMLElement>('.heatmap-cell.today')].map((cell) => cell.title)
const futureDays = (): number => host.querySelectorAll('.heatmap-cell.future').length
const shownYear = (): string | null => host.querySelector('.year')!.textContent
const go = (title: string): void => act(() => host.querySelector<HTMLElement>(`[title="${title}"], [aria-label="${title}"]`)!.click())

it('highlights the day that Today counts before the start of the study day', async () => {
  await open(new Date(2026, 5, 10, 1), [new Date(2026, 5, 10, 0, 59)])
  expect(host.textContent).toContain('Today: 1 card')
  expect(highlighted()).toEqual([`${label(new Date(2026, 5, 9))}: 1 card`])
})

it('highlights the new day from the start of the study day on', async () => {
  await open(new Date(2026, 5, 10, 4), [new Date(2026, 5, 10, 0, 59)])
  expect(host.textContent).toContain('Today: 0 cards')
  expect(highlighted()).toEqual([`${label(new Date(2026, 5, 10))}: 0 cards`])
})

it('stays in the old year at New Year until the study day starts', async () => {
  await open(new Date(2027, 0, 1, 1), [new Date(2027, 0, 1, 0, 59)])
  expect(shownYear()).toBe('2026')
  expect(highlighted()).toEqual([`${label(new Date(2026, 11, 31))}: 1 card`])
  expect(futureDays()).toBe(0)
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Next year"]')!.disabled).toBe(true)
})

it('opens the new year once its first study day has started, and comes back to it', async () => {
  await open(new Date(2027, 0, 1, 4), [new Date(2027, 0, 1, 0, 59)])
  expect(shownYear()).toBe('2027')
  expect(highlighted()).toEqual([`${label(new Date(2027, 0, 1))}: 0 cards`])
  go('Previous year')
  expect(shownYear()).toBe('2026')
  expect(highlighted()).toEqual([])
  go('Back to this year')
  expect(shownYear()).toBe('2027')
})
