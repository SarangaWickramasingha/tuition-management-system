import { EmptyState, ErrorNotice } from '../../components/Common'
import { colomboDateLabel, colomboWeekday } from '../../utils/formatters'

export const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function timeLabel(time) {
  return time?.slice(0, 5) || ''
}

function minutes(time) {
  const label = timeLabel(time)
  if (!label) return null
  const [hours, mins] = label.split(':').map(Number)
  return hours * 60 + mins
}

export function sortByStart(items) {
  return [...(items || [])].sort((a, b) =>
    timeLabel(a.time).localeCompare(timeLabel(b.time)) ||
    timeLabel(a.end_time).localeCompare(timeLabel(b.end_time)) ||
    (a.id ?? 0) - (b.id ?? 0),
  )
}

export function overlapGroups(items) {
  const sorted = sortByStart(items)
  const groups = []
  let cluster = null

  for (const item of sorted) {
    const start = minutes(item.time) ?? 0
    const end = minutes(item.end_time) ?? start
    if (cluster && start < cluster.end) {
      cluster.items.push({ item, start, end })
      cluster.end = Math.max(cluster.end, end)
      continue
    }
    cluster = { start, end, items: [{ item, start, end }] }
    groups.push(cluster)
  }

  return groups.map(group => {
    const lanes = []
    const placed = group.items.map(entry => {
      let lane = lanes.findIndex(laneEnd => laneEnd <= entry.start)
      if (lane === -1) {
        lane = lanes.length
        lanes.push(entry.end)
      } else {
        lanes[lane] = Math.max(lanes[lane], entry.end)
      }
      return { ...entry.item, lane }
    })
    return { overlap: lanes.length > 1, items: placed, lanes: lanes.length }
  })
}

function entryTime(item) {
  return `${timeLabel(item.time)}${item.end_time ? `–${timeLabel(item.end_time)}` : ''}`
}

function entryTitle(item) {
  return `${entryTime(item)} · ${item.class_name} · ${item.grade} · ${item.teacher_name || ''}`
}

function ClassEntry({ item }) {
  return <article className="calendar-class" title={entryTitle(item)}>
    <time>{entryTime(item)}</time>
    <strong>{item.class_name}</strong>
    <small>{item.grade}</small>
    <small className="calendar-teacher">{item.teacher_name || 'Unassigned teacher'}</small>
  </article>
}

function EntryGroup({ group }) {
  return <div className={`schedule-cluster${group.overlap ? ' is-overlap' : ''}`} style={{ '--lanes': group.lanes }}>
    {group.overlap && <span className="overlap-label">Overlapping classes</span>}
    <div className="schedule-cluster-items">
      {group.items.map(item => <div key={item.id} className="schedule-lane" style={{ '--lane': item.lane + 1 }}>
        <ClassEntry item={item} />
      </div>)}
    </div>
  </div>
}

export default function Schedule({
  classes = [],
  busy = false,
  error = '',
  onRetry,
  view = 'today',
  onViewChange,
  today = colomboWeekday(),
  dateLabel = colomboDateLabel(),
}) {
  const rows = Array.isArray(classes) ? classes : Array.isArray(classes?.results) ? classes.results : []
  const todayRows = sortByStart(rows.filter(item => item.day_of_week?.toLowerCase() === today.toLowerCase()))
  const weekGroups = weekDays.map(day => ({
    day,
    groups: overlapGroups(rows.filter(item => item.day_of_week?.toLowerCase() === day.toLowerCase())),
  }))
  const count = view === 'today' ? todayRows.length : rows.length

  return <section className="schedule-widget" aria-label="Class schedule">
    <div className="schedule-heading">
      <div>
        <h2>{view === 'today' ? 'Today’s classes' : 'Weekly class schedule'}</h2>
        <p>{view === 'today' ? dateLabel : 'Monday to Sunday'}</p>
      </div>
      <div className="schedule-controls">
        {!busy && !error && <span>{count} {count === 1 ? 'class' : 'classes'}</span>}
        <div className="schedule-switch" role="group" aria-label="Schedule view">
          {['today', 'week'].map(option => <button
            key={option} type="button" aria-pressed={view === option}
            onClick={() => onViewChange?.(option)}
          >{option === 'today' ? 'Today' : 'Week'}</button>)}
        </div>
      </div>
    </div>
    {error
      ? <ErrorNotice error={error} onRetry={onRetry} />
      : busy
        ? <p className="schedule-message" role="status">Loading schedule…</p>
        : view === 'today'
          ? todayRows.length
            ? <div className="schedule-today">
              <h3>{today}</h3>
              {overlapGroups(todayRows).map((group, index) => <EntryGroup key={index} group={group} />)}
            </div>
            : <EmptyState>No classes scheduled for {today}.</EmptyState>
          : rows.length
            ? <div className="schedule-scroll"><div className="week-columns">
              {weekGroups.map(({ day, groups }) => <section className="schedule-day" key={day} aria-label={`${day} schedule`}>
                <h3>{day}</h3>
                {groups.length
                  ? groups.map((group, index) => <EntryGroup key={index} group={group} />)
                  : <p className="schedule-empty-day">No classes</p>}
              </section>)}
            </div></div>
            : <EmptyState>No classes scheduled this week.</EmptyState>}
  </section>
}
