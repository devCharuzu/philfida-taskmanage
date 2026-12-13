import { toPresenceScheduleRecord, getPresenceScheduleWindow, getManilaDateTimeString } from './availability.js'

export const scheduled = item => item.type === 'travel' || item.type === 'leave'

export function overlaps(items, proposed, editingId) {
  const next = getPresenceScheduleWindow(proposed)
  return items.some(item => {
    if (item.id === editingId || !scheduled(item)) return false
    const other = getPresenceScheduleWindow(item)
    return next.start < other.end && other.start < next.end
  })
}

// Write only changed entries. Changing the kind of an entry must remove the old
// representation in the same transaction as the new one.
export function calendarDelta(before, after) {
  const delta = { items: [], remove: [], schedules: [], cancel: [] }
  const prior = new Map(before.map(item => [item.id, item]))
  const next = new Map(after.map(item => [item.id, item]))
  for (const item of before) {
    const current = next.get(item.id)
    if (!current || scheduled(item) !== scheduled(current)) {
      delta[scheduled(item) ? 'cancel' : 'remove'].push(item.id)
    }
  }
  for (const item of after) {
    const old = prior.get(item.id)
    if (scheduled(item)) {
      const record = toPresenceScheduleRecord(item)
      if (!old?.shared || JSON.stringify(record) !== JSON.stringify(toPresenceScheduleRecord(old))) {
        delta.schedules.push(record)
      }
    } else if (item !== old) {
      const { id, title, notes, date, time, color, attachments } = item
      delta.items.push({ id, title, notes, date, time, color, attachments, type: 'normal' })
    }
  }
  return delta
}

export function activeSchedule(schedules, now = new Date()) {
  const localTime = getManilaDateTimeString(now)
  return schedules.find(item => {
    const { start, end } = getPresenceScheduleWindow(item)
    return start <= localTime && localTime < end
  })
}

// datetime-local inputs represent office time. Keep explicit offsets intact.
export function taskDeadline(value) {
  if (!value) return null
  const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)
  return new Date(local ? value + '+08:00' : value).toISOString()
}

export function deadlineInput(value) {
  return value ? getManilaDateTimeString(new Date(value)).replace(' ', 'T') : ''
}
