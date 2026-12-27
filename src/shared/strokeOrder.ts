import type { HandwritingPoint, HandwritingStroke } from './handwriting'

export interface StrokeData {
  strokes: readonly string[]
  medians: readonly HandwritingStroke[]
}

export interface StrokeGroup {
  notice: string
  characters: Record<string, StrokeData>
}

export const strokeGroup = (character: string): string => ((character.codePointAt(0) ?? 0) >> 7).toString(16)

const EM = 1024
const TOP = 900
const GLYPH = 84
const MARGIN = 8
const SCALE = GLYPH / EM

export const STROKE_TRANSFORM = `translate(${MARGIN} ${MARGIN}) scale(${SCALE} ${-SCALE}) translate(0 ${-TOP})`

const inBox = ([x, y]: HandwritingPoint): HandwritingPoint => [MARGIN + x * SCALE, MARGIN + (TOP - y) * SCALE]

const distance = (a: HandwritingPoint, b: HandwritingPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1])

const lengthOf = (median: HandwritingStroke): number => median.slice(1).reduce((sum, point, i) => sum + distance(median[i], point), 0)

export const strokeTime = (median: HandwritingStroke): number => Math.round(250 + lengthOf(median) * 0.6)

export const medianPath = (median: HandwritingStroke): string => `M ${median.map(([x, y]) => `${x} ${y}`).join(' L ')}`

const NUMBER_OFFSET = 5
const NUMBER_ROOM = 6.5
const NUMBER_TURNS = [0, 45, -45, 90, -90, 135, -135, 180]

function numberSpots(median: HandwritingStroke): HandwritingPoint[] {
  const [start, ...rest] = median.map(inBox)
  const ahead = rest.find((point) => distance(start, point) > NUMBER_OFFSET) ?? rest.at(-1) ?? start
  const back = Math.atan2(start[1] - ahead[1], start[0] - ahead[0])
  return NUMBER_TURNS.map((turn) => {
    const angle = back + (turn * Math.PI) / 180
    const inside = (n: number): number => Math.min(96, Math.max(4, n))
    return [inside(start[0] + Math.cos(angle) * NUMBER_OFFSET), inside(start[1] + Math.sin(angle) * NUMBER_OFFSET)]
  })
}

export function numberPlaces(medians: readonly HandwritingStroke[]): HandwritingPoint[] {
  const places: HandwritingPoint[] = []
  for (const median of medians) {
    const room = (spot: HandwritingPoint): number => Math.min(...places.map((place) => distance(place, spot)))
    const spots = numberSpots(median)
    places.push(spots.find((spot) => room(spot) >= NUMBER_ROOM) ?? spots.reduce((best, spot) => (room(spot) > room(best) ? spot : best)))
  }
  return places
}

export function playedStrokes(counts: readonly number[], played: number | null): number[] {
  let left = played ?? 0
  return counts.map((count) => {
    const here = Math.min(count, left)
    left -= here
    return here
  })
}
