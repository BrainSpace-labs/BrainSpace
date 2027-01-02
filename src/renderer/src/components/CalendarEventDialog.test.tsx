// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CalendarEventDialog } from './CalendarEventDialog'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const onSave = vi.fn()
const onClose = vi.fn()

const click = (element: Element): void => act(() => (element as HTMLElement).click())
const button = (text: string): Element => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text)!
const open = (minutes: number): void =>
  act(() =>
    root.render(
      <CalendarEventDialog event={null} date="2026-12-11" initialTime="06:00" initialMinutes={minutes} space={null} spaces={[]} onSave={onSave} onClose={onClose} />
    )
  )

beforeEach(() => {
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('CalendarEventDialog', () => {
  it.each(['Lecture', 'Study block', 'Other'])('stays open with a message when the length of a %s cannot be saved', (kind) => {
    open(780)
    click(button(kind))
    click(button('Add'))
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('Choose a length between 5 minutes and 12 hours.')
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('does not check the length of an event without one', () => {
    open(780)
    click(button('Exam'))
    click(button('Add'))
    expect(onSave).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })
})
