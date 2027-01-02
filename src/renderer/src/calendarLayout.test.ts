import { describe, expect, it } from 'vitest'
import type { CalendarEvent, Occurrence } from '../../shared/calendar'
import {
  addMonths,
  layoutTimedEvents,
  minutesToTime,
  monthGridDays,
  moveEvent,
  occurrencesByDay,
  resizeEvent,
  shiftPeriod,
  startOfWeek,
  timeToMinutes,
  weekDays
} from './calendarLayout'

const occ = (event: CalendarEvent, date = event.date): Occurrence => ({ event, date })
const lecture = (id: string, time: string, minutes: number): CalendarEvent => ({
  id,
  kind: 'lecture',
  title: id,
  date: '2026-12-14',
  time,
  minutes,
  room: '',
  repeat: null,
  space: null
})

describe('calendar grid dates', () => {
  it('starts every week on Monday and returns 7 days', () => {
    expect(startOfWeek('2026-12-11')).toBe('2026-12-07')
    expect(startOfWeek('2026-12-13')).toBe('2026-12-07')
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14')
    expect(weekDays('2026-12-11')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13'
    ])
  })

  it('builds full Monday-to-Sunday weeks spanning the month', () => {
    const dec = monthGridDays('2026-12-11')
    expect(dec[0]).toBe('2026-11-30')
    expect(dec.at(-1)).toBe('2027-01-03')
    expect(dec.length).toBe(35)
    expect(dec.length % 7).toBe(0)
  })

  it('clamps month shifts to the end of shorter months', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(shiftPeriod('2026-12-11', 'week', 1)).toBe('2026-12-18')
    expect(shiftPeriod('2026-12-11', 'day', -1)).toBe('2026-12-10')
  })
})

describe('timed event layout', () => {
  it('converts times to minutes and back', () => {
    expect(timeToMinutes('09:30')).toBe(570)
    expect(minutesToTime(570)).toBe('09:30')
    expect(minutesToTime(2000)).toBe('23:59')
  })

  it('places overlapping events side-by-side and keeps non-overlapping ones full width', () => {
    const placed = layoutTimedEvents([
      occ(lecture('a', '09:00', 90)),
      occ(lecture('b', '09:30', 60)),
      occ(lecture('c', '10:00', 60)),
      occ(lecture('d', '14:00', 60)),
      occ({ id: 'dl', kind: 'deadline', title: 'Sheet', date: '2026-12-14', time: '23:59', done: false, space: null })
    ])
    expect(placed.map((p) => [p.occurrence.event.id, p.column, p.columns])).toEqual([
      ['a', 0, 3],
      ['b', 1, 3],
      ['c', 2, 3],
      ['d', 0, 1]
    ])
  })
})

describe('the events of each day', () => {
  const daysOf = (events: CalendarEvent[], from: string, to: string) =>
    [...occurrencesByDay(events, from, to)].map(([day, list]) => [day, list.map((o) => [o.event.id, o.date, o.carriedOver === true])])

  it('carries an event past midnight over to the following day, before what begins there', () => {
    const night = lecture('night', '23:30', 90)
    const early: CalendarEvent = { ...lecture('early', '00:15', 30), date: '2026-12-15' }
    expect(daysOf([early, night], '2026-12-14', '2026-12-15')).toEqual([
      ['2026-12-14', [['night', '2026-12-14', false]]],
      ['2026-12-15', [['night', '2026-12-14', true], ['early', '2026-12-15', false]]]
    ])
    expect(daysOf([night], '2026-12-15', '2026-12-15')).toEqual([['2026-12-15', [['night', '2026-12-14', true]]]])
    expect(daysOf([night], '2026-12-14', '2026-12-14')).toEqual([['2026-12-14', [['night', '2026-12-14', false]]]])
  })

  it('does not carry over what ends at midnight, has no known end, or comes from Apple Calendar already split by day', () => {
    const exam: CalendarEvent = { id: 'exam', kind: 'exam', title: '', date: '2026-12-14', time: '23:30', room: '', space: null }
    const other: CalendarEvent = { ...exam, id: 'other', kind: 'other', minutes: null, repeat: null }
    const apple = { ...other, id: 'apple', time: '00:00', minutes: 1500, apple: { id: 'a', name: 'Home', color: '' } } as CalendarEvent
    expect(daysOf([lecture('full', '12:00', 720), exam, other, apple], '2026-12-15', '2026-12-15')).toEqual([])
  })

  it('puts the rest of an event beside what overlaps it after midnight', () => {
    const early: CalendarEvent = { ...lecture('early', '00:15', 30), date: '2026-12-15' }
    const day = occurrencesByDay([lecture('night', '23:30', 90), early], '2026-12-15', '2026-12-15').get('2026-12-15')!
    expect(layoutTimedEvents(day).map((p) => [p.occurrence.event.id, p.startMin, p.endMin, p.column, p.columns])).toEqual([
      ['night', -30, 60, 0, 2],
      ['early', 15, 45, 1, 2]
    ])
  })
})

describe('moving and resizing events', () => {
  it('shifts a repeating series together with its end and skipped days', () => {
    const series: CalendarEvent = {
      id: 'l',
      kind: 'lecture',
      title: 'Analysis',
      date: '2026-12-14',
      time: '10:00',
      minutes: 90,
      room: 'H1',
      repeat: { until: '2027-01-04', skipped: ['2026-12-28'] },
      space: null
    }
    const second = occ(series, '2026-12-21')
    expect(moveEvent(second, second.date)).toEqual(series)
    expect(moveEvent(second, '2026-12-23', '11:30')).toEqual({
      ...series,
      date: '2026-12-16',
      time: '11:30',
      repeat: { until: '2027-01-06', skipped: ['2026-12-30'] }
    })
  })

  it('clamps resized durations within valid limits', () => {
    const block: CalendarEvent = { id: 'b', kind: 'block', title: 'Study', date: '2026-12-14', time: '10:00', minutes: 60, done: false, space: null }
    expect(resizeEvent(block, 90)).toMatchObject({ minutes: 90 })
    expect(resizeEvent(block, 2)).toMatchObject({ minutes: 5 })
    expect(resizeEvent(block, 900)).toMatchObject({ minutes: 720 })
  })
})
