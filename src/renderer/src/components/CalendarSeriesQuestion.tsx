import type { LocalDate } from '../../../shared/calendar'
import styles from '../css/CalendarSeriesQuestion.module.css'
import { Button } from './shadcn/button'

export function CalendarSeriesQuestion({
  date,
  dayName = 'this day',
  onAnswer
}: {
  date: LocalDate
  dayName?: string
  onAnswer: (onlyDay?: LocalDate) => void
}) {
  return (
    <div className={styles.question}>
      <p>Remove from {dayName} or the whole series?</p>
      <div className={styles.answers}>
        <Button type="button" variant="outline" size="xs" onClick={() => onAnswer(date)}>
          Only this day
        </Button>
        <Button type="button" variant="destructive" size="xs" onClick={() => onAnswer()}>
          Every week
        </Button>
      </div>
    </div>
  )
}
