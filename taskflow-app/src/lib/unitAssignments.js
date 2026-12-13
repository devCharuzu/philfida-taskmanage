// A supervisor can monitor incoming assignments, but only edit their own
// dispatches. Keep unrecognized and pre-history items visible and read-only.
export function unitAssignments(tasks, { history, users }, session) {
  const groups = { director: [], records: [], mine: [], other: [] }
  const byId = new Map(users.map(user => [String(user.ID), user]))
  const source = new Map()
  for (const entry of history) {
    const key = String(entry.TaskID)
    if (entry.Action === 'Dispatched' && !source.has(key)) source.set(key, entry)
  }
  for (const task of tasks) {
    const entry = source.get(String(task.TaskID))
    const id = entry?.ActorID
    const legacy = entry?.Actor
    const actor = id ? byId.get(String(id)) : users.find(u => u.Name === legacy || u.ID === legacy)
    const role = actor?.Role || legacy
    if (id && String(id) === String(session?.ID)) groups.mine.push(task)
    else if (role === 'Director') groups.director.push(task)
    else if (role === 'Records') groups.records.push(task)
    else groups.other.push(task)
  }
  return groups
}
