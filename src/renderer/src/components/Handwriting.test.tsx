// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('the stroke order of a Chinese character', () => {
  const showChinese = async (start: HandwritingStart, text = '水', checked = false, lang = 'zh'): Promise<void> => {
    act(() => root.render(<Handwriting text={text} lang={lang} start={start} checked={checked} onDone={onDone} checkRef={checkRef} />))
    await vi.waitFor(() => expect(button('Show strokes')).toBeDefined(), 10_000)
  }
  const numbers = (svg: Element): string[] => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? '')
  const model = (): SVGSVGElement[] => [...host.querySelectorAll<SVGSVGElement>('[role="img"][aria-label="水"] svg')]
  const written = (svg: Element): number => svg.querySelectorAll('g:has(> clipPath) > path').length
  const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

  afterEach(() => {
    vi.useRealTimers()
    delete document.documentElement.dataset.motion
  })

  it('numbers the strokes wherever the template or the model is shown', async () => {
    await showChinese('new')
    expect(numbers(boxes()[0])).toEqual(['1', '2', '3', '4'])
    click('Skip step')
    expect(numbers(boxes()[0])).toEqual(['1', '2', '3', '4'])
    click('Skip step')
    expect(numbers(boxes()[0])).toEqual([])
    expect(numbers(model()[0])).toEqual(['1', '2', '3', '4'])
    click('Skip step')
    expect(numbers(boxes()[0])).toEqual([])
    click('Skip step')
    expect(host.textContent).toContain('from memory')
    expect(host.querySelectorAll('svg text')).toHaveLength(0)
    expect(button('Show strokes')).toBeUndefined()
  })

  it('plays the strokes one by one before the first tracing, then asks to trace', async () => {
    await showChinese('new')
    act(() => root.render(null))
    act(() => root.render(<Handwriting text="水" lang="zh" start="known" checked={false} onDone={onDone} />))
    vi.useFakeTimers()
    click('Practise first')
    expect(host.textContent).toContain('Watch how it is written')
    expect(written(boxes()[0])).toBe(0)
    const seen = new Set<number>()
    for (let i = 0; i < 100 && !host.textContent.includes('Trace the template'); i++) {
      pass(100)
      seen.add(written(boxes()[0]))
    }
    expect([...seen]).toEqual([0, 1, 2, 3, 4])
    expect(host.textContent).toContain('Trace the template')
    expect(host.querySelector('clipPath')).toBeNull()
  })

  it('stops playing when the learner starts to draw, and plays again on request', async () => {
    await showChinese('new')
    expect(host.textContent).toContain('Watch how it is written')
    draw()
    expect(host.textContent).toContain('Trace the template')
    vi.useFakeTimers()
    click('Show strokes')
    pass(600)
    expect(written(boxes()[0])).toBe(1)
    click('Show strokes')
    expect(host.querySelector('clipPath')).toBeNull()
  })

  it('plays nothing by itself with reduced motion', async () => {
    document.documentElement.dataset.motion = 'reduce'
    await showChinese('new')
    expect(host.textContent).toContain('Trace the template')
    vi.useFakeTimers()
    click('Show strokes')
    pass(600)
    expect(written(boxes()[0])).toBe(1)
  })

  it('plays on the model next to the finished drawing', async () => {
    await showChinese('known', '水', true)
    vi.useFakeTimers()
    click('Show strokes')
    pass(600)
    expect(written(model()[0])).toBe(1)
  })

  it('gives every box its own outline to clip to', async () => {
    await showChinese('known', '爸爸', true)
    vi.useFakeTimers()
    click('Show strokes')
    for (let i = 0; i < 200 && host.querySelectorAll('clipPath').length < 2; i++) pass(100)
    const ids = [...host.querySelectorAll('clipPath')].map((clip) => clip.id)
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) expect(host.querySelector(`[clip-path="url(#${id})"]`)).not.toBeNull()
  })

  it('keeps the font’s template for Japanese and other scripts', async () => {
    act(() => root.render(<Handwriting text="水" lang="ja" start="new" checked={false} onDone={onDone} />))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(numbers(boxes()[0])).toEqual(['水'])
    expect(button('Show strokes')).toBeUndefined()
  })
})
