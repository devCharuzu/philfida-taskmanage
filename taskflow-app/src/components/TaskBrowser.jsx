import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore'
import TaskList, { statuses, EmptyState } from './TaskList'

// Preserve assignment ownership across name changes. Older dispatch records
// only carry the actor's display name.
function unitDispatches(tasks, data, session) {
  const dispatches = new Map()
  for (const entry of data.history) {
    const id = String(entry.TaskID)
    if (entry.Action === 'Dispatched' && !dispatches.has(id)) dispatches.set(id, entry)
  }
  return new Set(tasks.filter(task => {
    const entry = dispatches.get(String(task.TaskID))
    if (!entry || (entry.ActorID && String(entry.ActorID) === String(session.ID))) return false
    const actor = (entry.ActorID && data.users.find(user => String(user.ID) === String(entry.ActorID))) ||
      data.users.find(user => user.Name === entry.Actor || String(user.ID) === String(entry.Actor))
    return actor ? actor.Role === 'Unit Head' : entry.Actor?.toLowerCase().includes('unit head')
  }))
}

export default function TaskBrowser({ tasks, search, setSearch, units, ...props }) {
  const pending = useStore(s => s.pendingTask)
  const [highlight, setHighlight] = useState(null)
  const [status, setStatus] = useState('All')
  const [source, setSource] = useState('all')
  const [unit, setUnit] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [order, setOrder] = useState('newest')
  const viewKey = 'pf_task_view_' + (props.onStatus ? 'personal' : 'monitor')
  const [board, setBoard] = useState(() => {
    try {
      const saved = localStorage.getItem(viewKey)
      return saved ? saved === 'board' : !props.onStatus && window.matchMedia('(min-width: 1001px)').matches
    } catch { return false }
  })
  const personal = !!props.onStatus
  const byUnit = units && source !== 'all' && unitDispatches(tasks, props.data, props.session)
  const query = search.trim().toLowerCase()
  const results = tasks.filter(t => {
    if (byUnit && byUnit.has(t) !== (source === 'unit')) return false
    if (unit) {
      const owner = props.data.users.find(u => String(u.ID) === String(t.EmployeeID))
      if (unit !== (owner?.Unit || owner?.Office)) return false
    }
    return !query || [t.Title, t.DocumentNo, t.EmployeeName, t.Instructions].some(text => String(text || '').toLowerCase().includes(query))
  })
  if (order === 'due') {
    const due = task => task.Deadline ? new Date(task.Deadline).getTime() : Infinity
    results.sort((a,b) => due(a) - due(b))
  }
  const now = Date.now()
  const overdue = results.filter(task => task.Status !== 'Completed' && task.Deadline && new Date(task.Deadline).getTime() <= now).length
  const stages = Object.keys(statuses)
  for (const task of results) if (!stages.includes(task.Status)) stages.push(task.Status)
  const label = key => key === 'All' ? 'All' : key === 'Assigned' && personal ? 'New' : statuses[key]?.[1] || key || 'Other'
  const matching = key => key === 'All' ? results : results.filter(task => task.Status === key)
  // Wait for the right tab and (for unit heads) dispatch source. A notification
  // can arrive before the workspace mounts, or while filters hide this task.
  useEffect(() => {
    if (!pending) {
      // A later search must not steal keyboard focus when the row reappears.
      if (highlight && !matching(status).some(t => t.TaskID === highlight.taskId)) setHighlight(null)
      return
    }
    if (!tasks.some(t => t.TaskID === pending.taskId)) return
    if (!matching(status).some(t => t.TaskID === pending.taskId)) reset()
    setHighlight(pending)
    useStore.getState().setPendingTask(null)
  }, [pending, tasks, highlight, status, query, source, unit])
  const listProps = { ...props, highlight, onDismissHighlight: () => setHighlight(null) }
  const extras = Number(!!unit) + Number(source !== 'all') + Number(order !== 'newest')
  const filtered = !!(query || unit || source !== 'all' || status !== 'All')
  const empty = filtered ? 'No tasks match your filters.' : personal ? 'Your new tasks will appear here.' : 'No tasks yet.'
  function reset() {
    setUnit('')
    setSource('all')
    setOrder('newest')
    setStatus('All')
    setSearch('')
  }
  function changeView(next) {
    setBoard(next)
    setStatus('All')
    try { localStorage.setItem(viewKey, next ? 'board' : 'list') } catch { /* session only */ }
  }

  return (
    <>
      <div className="desk-filters">
        {board && <div className="board-summary">
          {results.length} {results.length === 1 ? 'task' : 'tasks'}
          {overdue > 0 && <span><i className="bi bi-clock" aria-hidden="true" /> {overdue} overdue</span>}
        </div>}
        {!board && <div className="state-filters" role="group" aria-label="Task status">
          {['All', ...stages].map(key =>
            <button key={key} aria-pressed={key === status} onClick={() => setStatus(key)}>
              {label(key)} <span>{matching(key).length}</span>
            </button>
          )}
        </div>}
        <div className="task-search">
          <label>
            <i className="bi bi-search" aria-hidden="true" />
            <input type="search" aria-label={personal ? 'Search tasks' : 'Search tasks or personnel'}
              placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <button className="filter-options" aria-label="Filters and sort" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
            <i className="bi bi-sliders" aria-hidden="true" /><span>Filters</span>{extras > 0 && <b>{extras}</b>}
          </button>
          <div className="view-options" role="group" aria-label="Task layout">
            {['List', 'Board'].map((name, index) => (
              <button key={name} aria-label={name + ' view'} title={name + ' view'}
                aria-pressed={board === !!index} onClick={() => changeView(!!index)}>
                <i className={index ? 'bi bi-kanban' : 'bi bi-list-ul'} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>
      {showFilters && <div className="task-options">
        {units && <>
          <label>Unit
            <select value={unit} onChange={e => setUnit(e.target.value)}>
              <option value="">All units</option>
              {units.map(u => <option key={u}>{u}</option>)}
            </select>
          </label>
          <label>Dispatched by
            <select value={source} onChange={e => setSource(e.target.value)}>
              <option value="all">All senders</option>
              <option value="office">{props.session.Role === 'Director' ? 'My dispatches' : 'Regional office'}</option>
              <option value="unit">Unit heads</option>
            </select>
          </label>
        </>}
        <label>Sort by
          <select value={order} onChange={e => setOrder(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="due">Earliest deadline</option>
          </select>
        </label>
        <button className="auth-link" onClick={reset}>Reset</button>
      </div>}
      {filtered && <div className="task-results">
        <span role="status">{matching(status).length} of {tasks.length} tasks</span>
        <button className="auth-link" onClick={reset}><i className="bi bi-x-lg" aria-hidden="true" /> Clear filters</button>
      </div>}
      {board && results.length ? (
        <div className="task-board">
          {stages.map(key =>
            <div className="task-lane" key={key} data-stage={key}>
              <h2><i className={'bi bi-' + (statuses[key]?.[0] || 'circle')} aria-hidden="true" />{label(key)} <span>{matching(key).length}</span></h2>
              <TaskList {...listProps} tasks={matching(key)} title={label(key)} lane empty="No tasks here" />
            </div>
          )}
        </div>
      ) : !matching(status).length ? <EmptyState icon={filtered ? 'search' : 'inbox'}>{empty}</EmptyState>
        : <TaskList {...listProps} tasks={matching(status)} />}
    </>
  )
}
