import { addDays, daysBetween, repeats, type CalendarEvent, type LocalDate } from './calendar'

export function skippedForFirstDay(event: CalendarEvent, firstDay: LocalDate): LocalDate[] {
  if (!repeats(event)) return []
  const daysWithinWeek = daysBetween(event.date, firstDay) % 7
  return event.repeat.skipped.map((day) => addDays(day, daysWithinWeek))
}
