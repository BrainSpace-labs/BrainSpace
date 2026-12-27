// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HandwritingStart } from '../../../shared/handwriting'
import { Handwriting } from './Handwriting'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
const onDone = vi.fn<(written: boolean) => void>()
const checkRef: { current: (() => void) | null } = { current: null }

beforeEach(() => {
  onDone.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const show = (start: HandwritingStart, text = '水', checked = false): void =>
  act(() => root.render(<Handwriting text={text} start={start} checked={checked} onDone={onDone} checkRef={checkRef} />))

const button = (label: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(label))
const click = (label: string): void => act(() => button(label)!.click())
const boxes = (): SVGSVGElement[] => [...host.querySelectorAll<SVGSVGElement>('svg[aria-label^="Drawing box"]')]
const ink = (box = 0): number => boxes()[box].querySelectorAll('path').length
const glyphs = (): number => boxes()[0].querySelectorAll('text').length

const pointer = (type: string, box: number, x: number, init: PointerEventInit = {}): void =>
  act(() => {
    boxes()[box].dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: x, ...init }))
  })
const draw = (box = 0, init: PointerEventInit = {}): void => {
  pointer('pointerdown', box, 1, init)
  pointer('pointermove', box, 20, init)
  pointer('pointerup', box, 20, init)
}

it('goes through 10, 6, 4, 2 and 1 repetitions with less help each time', () => {
  show('new')
  const seen: string[] = []
  for (let i = 0; i < 23; i++) {
    const count = /Step \d of 5 · \d+ of (\d+)/.exec(host.textContent ?? '')!
    seen.push(`${count[1]}:${glyphs()}`)
    draw()
    act(() => checkRef.current!())
  }
  const times = (n: number, glyph: number): string[] => Array.from({ length: n }, () => `${n}:${glyph}`)
  expect(seen).toEqual([...times(10, 1), ...times(6, 1), ...times(4, 0), ...times(2, 0), ...times(1, 0)])
  expect(onDone).toHaveBeenCalledExactlyOnceWith(true)
})

it('goes on only when every box has something in it', () => {
  show('new', '你好')
  expect(boxes()).toHaveLength(2)
  draw(0)
  expect(button('Next')!.disabled).toBe(true)
  act(() => checkRef.current!())
  expect(host.textContent).toContain('1 of 10')
  draw(1)
  click('Next')
  expect(host.textContent).toContain('2 of 10')
  expect(ink()).toBe(0)
})

it('undoes the last stroke in the box it was drawn in, and clears them all', () => {
  show('new', '你好')
  draw(0)
  draw(1)
  draw(0)
  expect([ink(0), ink(1)]).toEqual([2, 1])
  click('Undo last stroke')
  click('Undo last stroke')
  expect([ink(0), ink(1)]).toEqual([1, 0])
  draw(1)
  click('Clear')
  expect([ink(0), ink(1)]).toEqual([0, 0])
})

it('shows the template on Peek until the next stroke', () => {
  show('forgotten')
  click('Skip step')
  click('Skip step')
  expect(glyphs()).toBe(0)
  click('Peek')
  expect(glyphs()).toBe(1)
  draw()
  expect(glyphs()).toBe(0)
})

it('asks a known card once from memory, with the steps on request', () => {
  show('known')
  expect(host.textContent).toContain('from memory')
  expect(host.textContent).not.toContain('Step')
  click('Practise first')
  expect(host.textContent).toContain('Step 1 of 5 · 1 of 10')
})

it('gives up on a known card without a drawing', () => {
  show('known')
  act(() => checkRef.current!())
  expect(onDone).not.toHaveBeenCalled()
  click('Don’t know')
  expect(onDone).toHaveBeenCalledExactlyOnceWith(false)
})

it('shows the drawing with the template once checked, and takes no more strokes', () => {
  show('known')
  draw()
  show('known', '水', true)
  expect(host.querySelector('[role="img"][aria-label="水"]')).not.toBeNull()
  expect(glyphs()).toBe(1)
  draw()
  expect(ink()).toBe(1)
})

it('ignores a resting palm once a pen was used, and a second finger while drawing', () => {
  show('known')
  draw(0, { pointerType: 'touch' })
  expect(ink()).toBe(1)
  pointer('pointerdown', 0, 1, { pointerType: 'pen', pointerId: 5 })
  draw(0, { pointerType: 'touch', pointerId: 6 })
  pointer('pointerup', 0, 9, { pointerType: 'pen', pointerId: 5 })
  expect(ink()).toBe(2)
  draw(0, { pointerType: 'touch', pointerId: 7 })
  expect(ink()).toBe(2)
})

it('keeps a palm and a second finger out of the other boxes too', () => {
  show('known', '你好')
  pointer('pointerdown', 0, 1, { pointerType: 'touch', pointerId: 2 })
  draw(1, { pointerType: 'touch', pointerId: 3 })
  pointer('pointerup', 0, 9, { pointerType: 'touch', pointerId: 2 })
  expect([ink(0), ink(1)]).toEqual([1, 0])
  draw(0, { pointerType: 'pen', pointerId: 5 })
  draw(1, { pointerType: 'touch', pointerId: 6 })
  expect([ink(0), ink(1)]).toEqual([2, 0])
  draw(1, { pointerType: 'pen', pointerId: 5 })
  expect(ink(1)).toBe(1)
})
