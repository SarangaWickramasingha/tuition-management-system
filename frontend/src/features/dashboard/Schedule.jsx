const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function minutes(time) {
  if (!time) return null
  const [hours, mins] = time.slice(0, 5).split(':').map(Number)
  return hours * 60 + mins
}

function timeLabel(time) {
  return time?.slice(0, 5) || ''
}

export default function Schedule({ classes, busy }) {
  const hourStart = 7
  const hourEnd = 21
  const slotHeight = 38
  const weekHeight = (hourEnd - hourStart) * slotHeight
  const grouped = weekDays.map(day => ({ day, classes: (classes || []).filter(item => item.day_of_week === day).sort((a, b) => (a.time || '').localeCompare(b.time || '')) }))

  return <section className="schedule-widget" aria-label="Weekly class schedule">
    <div className="schedule-heading"><div><h2>Weekly class schedule</h2><p>Classes by day and time</p></div>{!busy && <span>{classes.length} classes</span>}</div>
    {busy ? <p className="schedule-message">Loading schedule…</p> : <div className="schedule-scroll"><div className="week-calendar">
      <div className="calendar-corner" />
      {grouped.map(({ day }) => <div className="calendar-day-heading" key={day} title={day}>{day.slice(0, 3)}</div>)}
      <div className="calendar-time-axis">{Array.from({ length: hourEnd - hourStart }, (_, index) => <div key={index} style={{ height: slotHeight }}>{`${String(hourStart + index).padStart(2, '0')}:00`}</div>)}</div>
      {grouped.map(({ day, classes: dayClasses }) => <section className="calendar-day-column" key={day} aria-label={`${day} schedule`} style={{ height: weekHeight }}>
        {Array.from({ length: hourEnd - hourStart }, (_, index) => <div className="calendar-hour-line" key={index} style={{ top: index * slotHeight }} />)}
        {dayClasses.map(item => {
          const start = minutes(item.time)
          const end = minutes(item.end_time) || start + 60
          const visibleStart = Math.max(start, hourStart * 60)
          const visibleEnd = Math.min(end, hourEnd * 60)
          if (visibleEnd <= visibleStart) return null
          const top = (visibleStart - hourStart * 60) / 60 * slotHeight
          const height = Math.max(24, (visibleEnd - visibleStart) / 60 * slotHeight - 2)
          const time = `${timeLabel(item.time)}${item.end_time ? `–${timeLabel(item.end_time)}` : ''}`
          return <article className="calendar-class" key={item.id} style={{ top, height }} title={`${time} · ${item.class_name} · ${item.grade} · ${item.teacher_name || ''}`}>
            <time>{time}</time><strong>{item.class_name}</strong><small>{item.grade}</small>
          </article>
        })}
      </section>)}
    </div></div>}
  </section>
}
