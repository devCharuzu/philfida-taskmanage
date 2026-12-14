import { Avatar, rosterUser } from './ProfilePhoto'
import { ImagePreview, isImagePath } from './Attachments'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getUnreadCommentCount } from '../lib/api'
import { normalizeStatus } from './PresenceToggle'
import UserStatusPopover from './UserStatusPopover'
import TaskTimeline from './TaskTimeline'
import DeadlineProgress from './DeadlineProgress'

export const statuses = {
  Assigned: ['inbox', 'Assigned'],
  Received: ['clock', 'In progress'],
  Completed: ['check2-circle', 'Done'],
}

export function TaskHeading({ title, onDispatch, children }) {
  return (
    <div className="task-heading">
      <h1>{title}</h1>
      {children}
      {onDispatch && (
        <button className="dispatch-action btn-primary" aria-label="Dispatch task" onClick={onDispatch}>
          <i className="bi bi-plus-lg" aria-hidden="true" />Dispatch
        </button>
      )}
    </div>
  )
}

export function Availability({ groups, onOpen }) {
  const counts = Object.values(groups).flat().length
  if (!counts) return null
  const summary = groups.Available.length + ' of ' + counts + ' available'
  return (
    <div className="availability">
      {onOpen ? (
        <button onClick={onOpen} title="Personnel availability">
          <i className="bi bi-people" aria-hidden="true" /><span className="sr-only">Personnel </span>{summary}
          <i className="bi bi-chevron-right" aria-hidden="true" />
        </button>
      ) : <span>{summary}</span>}
    </div>
  )
}

export function EmptyState({ children, icon = 'inbox' }) {
  return (
    <div className="desk-empty">
      <div aria-hidden="true"><i className={'bi bi-' + icon} /></div>
      {children}
    </div>
  )
}

function groupByTask(rows) {
  const groups = new Map()
  for (const row of rows) {
    const id = String(row.TaskID)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(row)
  }
  return groups
}

export default function TaskList({ tasks, title, lane, empty, highlight, onDismissHighlight, session, data, onChat, onEdit, onFile, onArchive, onDelete, selected, onSelect, onStatus, loading, unitMonitor }) {
  const personal = !!onStatus
  const employees = useMemo(() => new Map(data.users.map(user => [String(user.ID), user])), [data.users])
  const byTask = useMemo(() => groupByTask(data.history), [data.history])
  const threads = useMemo(() => groupByTask(data.comments), [data.comments])
  return (
    <section className="task-group" aria-label={title || 'Assignments'}>
      {title && !lane && <h2>{title}<span>{tasks.length}</span></h2>}
      {!tasks.length ? <EmptyState>{empty}</EmptyState> :
        <div className="task-sheet">
          <div className="work-row work-head" aria-hidden="true">
            <span>Task</span><span>{personal ? 'From' : 'Assigned to'}</span><span>Status</span><span>Deadline</span><span>Actions</span>
          </div>
          {tasks.map(task => {
            const employee = employees.get(String(task.EmployeeID))
            const history = byTask.get(String(task.TaskID)) || []
            const unread = getUnreadCommentCount(threads.get(String(task.TaskID)) || [], task.TaskID, session?.Name || '', session?.ID)
            return <TaskEntry users={data.users} highlight={highlight?.taskId === task.TaskID ? highlight : null}
              onDismissHighlight={onDismissHighlight} key={task.TaskID} {...{task, employee, history, unread, personal, unitMonitor,
              onChat, onEdit, onFile, onArchive, onDelete, onSelect, onStatus}}
              checked={selected?.includes(task.TaskID)} busy={loading?.has(task.TaskID)} />
          })}
        </div>
      }
    </section>
  )
}

function TaskInstructions({ instructions }) {
  const [full, setFull] = useState(false)
  const lines = instructions.split('\n', 4).join('\n')
  const preview = lines.length > 260 ? lines.slice(0, 260).replace(/\s+\S*$/, '') : lines
  const long = preview.length < instructions.length
  return <>
    <p>{long && !full ? preview.trimEnd() + '…' : instructions}</p>
    {long && <button className="task-more" aria-expanded={full} onClick={() => setFull(!full)}>
      {full ? 'Show less' : 'See more'} <i className={full ? 'bi bi-chevron-up' : 'bi bi-chevron-down'} aria-hidden="true" />
    </button>}
  </>
}

function TaskEntry({ users, highlight, onDismissHighlight, task, employee, history, unread, personal, unitMonitor, onChat, onEdit, onFile, onArchive, onDelete, onSelect, onStatus, checked, busy }) {
  const [expanded, setExpanded] = useState(false)
  const open = !!highlight || expanded
  const entry = useRef(null)
  const heading = useRef(null)
  useEffect(() => {
    if (!highlight) return
    const frame = requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      entry.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [highlight])
  const [confirm, setConfirm] = useState(false)
  const { TaskID: id, Status: status, Deadline: deadline, Priority: priority } = task
  const [icon, state] = statuses[status] || ['circle', status]
  const title = task.Title?.replace(/^\[\s*[^\]]+\s*\]\s*/, '').trim() || task.Title || 'Untitled task'
  const doc = task.TaskNo || task.DocumentNo || task.Title?.match(/^\[([^\]]+)\]/)?.[1]
  const files = task.FileLink?.split('|').filter(Boolean) || []
  const dispatch = history.find(h => h.Action === 'Dispatched')
  const from = task.Instructions?.match(/^From:\s*(.+)$/im)?.[1]?.trim() || dispatch?.Actor
  const name = personal ? from : task.EmployeeName
  const owner = personal ? rosterUser(users, from === dispatch?.Actor ? dispatch?.ActorID : null, from) : employee
  const unit = employee?.Unit || employee?.Office
  const showPriority = priority && priority !== 'Normal'
  const showCategory = task.Category && task.Category !== 'General'
  const showMeta = doc || showPriority || showCategory || files.length > 0
  const presence = normalizeStatus(employee?.Status)
  const due = deadline && new Date(deadline)
  const overdue = due && status !== 'Completed' && Date.now() >= due.getTime()
  const dueTime = due && /[T ]\d{2}:\d{2}/.test(deadline) && due.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
  const next = status === 'Assigned' ? 'Received' : status === 'Received' ? 'Completed' : null
  const change = () => onStatus(id, next)
  const toggle = () => {
    if (highlight) {
      onDismissHighlight()
      heading.current?.focus({ preventScroll: true })
    }
    setExpanded(!open)
    setConfirm(false)
  }

  return (
    <article className="work-item" ref={entry} data-highlighted={highlight ? true : undefined}>
      {highlight && <div className="task-origin">
        <button onClick={() => window.dispatchEvent(new Event('open-inbox'))}>
          <i className="bi bi-arrow-left" aria-hidden="true" /> Back to notifications
        </button>
        <button aria-label="Close task details" title="Close task details" onClick={toggle}>
          <i className="bi bi-x-lg" aria-hidden="true" />
        </button>
      </div>}
      <div className="work-row">
        <div className="work-subject">
          {onSelect && <input type="checkbox" aria-label={'Select ' + title} checked={!!checked} onChange={() => onSelect(id)} />}
          <button ref={heading} aria-expanded={open} onClick={toggle} className="work-title">
            <strong>{title}</strong>
            {showMeta && <span>
              {doc && <span>#{doc}</span>}
              {showPriority && <span data-priority={priority}><i className="bi bi-flag" aria-hidden="true" /> {priority}</span>}
              {showCategory && <span>{task.Category}</span>}
              {files.length > 0 && <span><i className="bi bi-paperclip" aria-hidden="true" /> {files.length}</span>}
            </span>}
          </button>
        </div>
        <div className="work-owner">
          {name && <Avatar className="" photo={owner?.ProfilePic} name={name} />}
          <div>
            {unitMonitor ? <UserStatusPopover key={employee?.Status} name={name} status={employee?.Status} chipClassName="work-name" /> : <strong><span className="owner-label">{personal ? 'From ' : 'To '}</span>{name || 'Unspecified'}</strong>}
            {!personal && <small>{[unit, presence !== 'Available' && presence].filter(Boolean).join(' · ')}</small>}
          </div>
        </div>
        <div className="work-state"><span data-state={status}><i className={'bi bi-' + icon} aria-hidden="true" />{personal && status === 'Assigned' ? 'New' : state}</span></div>
        <div className={'work-date' + (overdue ? ' overdue' : '')}>
          {deadline ? <time dateTime={deadline}><i className="bi bi-calendar4" aria-hidden="true" />{due.toLocaleDateString('en-PH', {timeZone:'Asia/Manila', month:'short', day:'numeric', year:'numeric'})}</time> : 'No deadline'}
          {(overdue || dueTime) && <small>{[dueTime, overdue && 'Overdue'].filter(Boolean).join(' · ')}</small>}
        </div>
        <div className="work-actions">
          {personal && next && <button className="task-step" disabled={busy} onClick={change}>{busy ? 'Saving…' : next === 'Received' ? 'Accept' : 'Complete'}</button>}
          {onChat && <button className="task-icon" aria-label={'Open chat for ' + title + (unread ? ', ' + unread + ' unread' : '')} title="Open chat" onClick={() => onChat(task)}>
            <i className="bi bi-chat-left-text" aria-hidden="true" />{unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}
          </button>}
          <button className="task-icon" aria-expanded={open} aria-label={'Details and actions for ' + title} title="Details and actions" onClick={toggle}>
            <i className="bi bi-chevron-down" aria-hidden="true" />
          </button>
        </div>
      </div>
      {open && (
        <div className="work-detail">
          <div>
            <h3>Instructions</h3>
            <div className="task-spec">{[priority, task.Category].filter(Boolean).join(' · ')}</div>
            <TaskInstructions instructions={task.Instructions || 'No additional instructions.'} />
            <div className="detail-buttons">
              {files.map(url => {
                let file = url.split('?')[0].split('/').pop() || 'Attachment'
                try { file = decodeURIComponent(file) } catch { /* keep literal percent signs */ }
                return <button key={url} className="max-w-full" onClick={() => onFile({url, name:file})}>
                  {isImagePath(url) ? <ImagePreview compact path={url} name={file} /> : <i className="bi bi-paperclip" aria-hidden="true" />}
                  <span className="truncate">{file}</span>
                </button>
              })}
            </div>
            {onEdit && <div className="detail-buttons">
              <button onClick={() => onEdit(task)}><i className="bi bi-pencil" aria-hidden="true" />Edit task</button>
              {onArchive && <button onClick={() => onArchive(id, !onDelete)}><i className="bi bi-archive" aria-hidden="true" />{onDelete ? 'Restore' : 'Archive'}</button>}
              {onDelete && !confirm && <button className="danger" onClick={() => setConfirm(true)}><i className="bi bi-trash3" aria-hidden="true" />Delete</button>}
              {confirm && <><button onClick={() => setConfirm(false)}>Cancel</button><button className="danger" onClick={() => onDelete(id)}>Delete permanently</button></>}
            </div>}
          </div>
          <div>
            <h3>Activity</h3>
            <TaskTimeline task={task} history={history} />
            <DeadlineProgress task={task} />
          </div>
        </div>
      )}
    </article>
  )
}
