import test from 'node:test'
import assert from 'node:assert/strict'
import { deadlineInput, taskDeadline, activeSchedule, calendarDelta, overlaps } from '../src/lib/calendar.js'
import { LEAVE_TYPES, toCalendarReminder } from '../src/lib/availability.js'

const leave = { id:'a', type:'leave', date:'2030-04-03', time:'08:00', returnDate:'2030-04-05', timeEnd:'16:00', shared:true }
const personal = { id:'b', type:'normal', title:'Private', date:leave.date, time:'11:00' }

test('Wellness Leave survives scheduling, calendar sync and editing', () => {
  const leaveType = 'Wellness Leave'
  assert.ok(LEAVE_TYPES.includes(leaveType))
  const [schedule] = calendarDelta([], [{...leave, leaveType, leaveReason:'Rest'}]).schedules
  assert.equal(schedule.LeaveType, leaveType)
  const reminder = toCalendarReminder(schedule)
  assert.equal(reminder.title, 'On Leave: Wellness Leave — Rest')
  assert.equal(calendarDelta([reminder], [{...reminder, timeEnd:'17:00'}]).schedules[0].LeaveType, leaveType)
})

test('calendar synchronization changes only edited entries, including type changes', () => {
  const unchanged = calendarDelta([leave,personal], [leave,personal])
  assert.deepEqual(unchanged, {items:[],schedules:[],remove:[],cancel:[]})
  const change = calendarDelta([leave,personal], [{...leave,type:'normal',title:'Private'}, {...personal,type:'travel'}])
  assert.deepEqual(change.remove, ['b'])
  assert.deepEqual(change.cancel, ['a'])
  assert.equal(change.schedules[0].ID, 'b')
  assert.equal(change.items[0].id, 'a')
  assert.equal(change.items[0].type, 'normal')
})

test('Manila windows include the start and exclude the return minute', () => {
  assert.equal(activeSchedule([leave], new Date('2030-04-03T00:00:00Z')), leave)
  assert.equal(activeSchedule([leave], new Date('2030-04-05T08:00:00Z')), undefined)
  assert.equal(overlaps([leave], {...leave, date:leave.returnDate, time:'15:59'}), true)
  assert.equal(overlaps([leave], {...leave, date:leave.returnDate, time:'16:00'}), false)
  assert.equal(overlaps([leave], leave, leave.id), false)
})

test('Manila task deadlines keep the same day and minute after dispatch and editing', () => {
  for (const time of ['00:00','16:30','23:59']) {
    const local = '2027-02-19T' + time
    const stored = taskDeadline(local)
    assert.equal(deadlineInput(stored), local)
    assert.equal(taskDeadline(stored), stored)
  }
  assert.equal(taskDeadline('2027-02-19T16:30'), '2027-02-19T08:30:00.000Z')
  assert.equal(taskDeadline(''), null)
  assert.equal(deadlineInput(null), '')
})
