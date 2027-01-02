import { describe, expect, it } from 'vitest'
import { skippedForFirstDay } from './calendarSeries'

const series = {
  id: 'l',
  kind: 'lecture' as const,
  title: 'Analysis',
  date: '2026-12-11',
  time: '10:00',
  minutes: 90,
  room: 'H1',
  repeat: { until: '2027-01-01', skipped: ['2026-12-18', '2026-12-25'] },
  space: null
}

describe('skippedForFirstDay', () => {
  it.each([
    ['keeps them without a change', '2026-12-11', ['2026-12-18', '2026-12-25']],
    ['moves them a day later', '2026-12-12', ['2026-12-19', '2026-12-26']],
    ['moves them to an earlier weekday', '2026-12-07', ['2026-12-14', '2026-12-21']],
    ['keeps them when the series starts a week later', '2026-12-18', ['2026-12-18', '2026-12-25']],
    ['keeps them when the series starts two weeks earlier', '2026-11-27', ['2026-12-18', '2026-12-25']],
    ['moves them by the weekday only when it starts eight days later', '2026-12-19', ['2026-12-19', '2026-12-26']]
  ])('finds the skipped days for another first day: %s', (_case, firstDay, skipped) => {
    expect(skippedForFirstDay(series, firstDay)).toEqual(skipped)
  })

  it('finds no skipped days for an event that does not repeat', () => {
    expect(skippedForFirstDay({ ...series, repeat: null }, '2026-12-20')).toEqual([])
  })
})
