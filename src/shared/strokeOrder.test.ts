import { describe, expect, it } from 'vitest'
import type { HandwritingStroke } from './handwriting'
import { medianPath, numberPlaces, playedStrokes, strokeGroup, strokeTime } from './strokeOrder'

const DOWN: HandwritingStroke = [[200, 700], [200, 400], [200, 100]]
const RIGHT: HandwritingStroke = [[200, 700], [500, 700], [800, 700]]

describe('stroke order', () => {
  it('puts neighbouring characters in one group, and rare ones in their own', () => {
    expect(strokeGroup('一')).toBe(strokeGroup('七'))
    expect(strokeGroup('一')).not.toBe(strokeGroup('水'))
    expect(strokeGroup('𠀀')).toBe('400')
  })

  it('places a number just before the start of its stroke, inside the box', () => {
    const [[x, y]] = numberPlaces([DOWN])
    expect(x).toBeCloseTo(8 + (200 * 84) / 1024)
    expect(y).toBeCloseTo(8 + ((900 - 700) * 84) / 1024 - 5)
    const [corner] = numberPlaces([[[0, 900], [1000, 0]]])
    expect(corner.every((n) => n >= 4 && n <= 96)).toBe(true)
  })

  it('keeps the numbers of strokes that start at the same point apart', () => {
    const places = numberPlaces([DOWN, RIGHT, DOWN])
    for (const [i, a] of places.entries())
      for (const b of places.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThanOrEqual(6.5)
  })

  it('takes longer over a longer stroke', () => {
    expect(strokeTime([[0, 0], [100, 0]])).toBe(310)
    expect(strokeTime(DOWN)).toBeGreaterThan(310)
    expect(medianPath(RIGHT)).toBe('M 200 700 L 500 700 L 800 700')
  })

  it('plays the characters of a word one after the other', () => {
    expect(playedStrokes([7, 6], null)).toEqual([0, 0])
    expect(playedStrokes([7, 6], 5)).toEqual([5, 0])
    expect(playedStrokes([7, 6], 9)).toEqual([7, 2])
    expect(playedStrokes([7, 0, 6], 9)).toEqual([7, 0, 2])
  })
})
