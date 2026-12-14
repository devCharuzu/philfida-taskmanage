// Preferences live next to this device's other settings, separately for each staff role.
const key = user => 'taskflow_tour_' + JSON.stringify([String(user.ID), user.Role])

export function tourPreference(user) {
  try { return localStorage.getItem(key(user)) || 'first' }
  catch { return 'first' }
}

export function saveTourPreference(user, repeat) {
  try {
    localStorage.setItem(key(user), repeat ? 'always' : 'off')
    return true
  } catch { return false }
}

export function offerTour(user, signedIn) {
  if (!user?.ID || user.AccountStatus !== 'Active') return false
  try {
    if (localStorage.getItem('taskflow_pending_alert') ||
        sessionStorage.getItem('taskflow_pending_notification') ||
        sessionStorage.getItem('philfida_open_announcement')) return false
  } catch { /* storage is optional */ }
  const mode = tourPreference(user)
  return mode === 'first' || (mode === 'always' && signedIn)
}

// The step list is frozen when the user leaves the introduction. A background
// sync must not change the current index. Missing optional controls are skipped.
export function tourSteps(role, { tasks = true, status = true, availability = true, phone = false, widget = false, desktop = true } = {}) {
  const personal = role === 'Employee' || role === 'Unit Head'
  const office = ['Administrator', 'Director', 'Records'].includes(role)
  let tab = personal ? 'my-tasks' : 'monitor'
  const steps = []
  function add(selector, title, body, panel) {
    steps.push({ tab, selector, title, body, panel })
  }
  function visit(view, title, body) {
    tab = view
    add('[data-view="' + tab + '"]', title, body)
  }

  visit(tab, 'Welcome to TaskFlow', personal
    ? 'Your assignments live here. Select Next to explore your workspace. The tour won’t change your tasks.'
    : 'Monitor shows the tasks assigned across your region. Select Next to explore the controls without sending anything.')
  add('.desk-filters .task-search label', 'Find a task', 'Search by title, reference number or instructions. Clear the search to see the full list again.')
  add('.filter-options', 'Filter and sort', office
    ? 'Open Filters to choose a unit or sender. Choose Earliest deadline under Sort by to see what’s due first.'
    : 'Open the sliders and choose Earliest deadline under Sort by. Use Reset to return to the newest tasks.')
  add('.view-options', 'List or board', 'Choose the list icon for rows or the board icon to group tasks by progress. The filled button shows your current view.')
  if (tasks) {
    add('.work-title', 'Open task details', personal
      ? 'Select a task title to see instructions, attached files and its history. Select the title again to close it.'
      : 'Select a title to see instructions, files and history. Use Edit task to make changes or Archive to move the task out of Monitor.')
    if (personal && status) add('.task-step', 'Update your progress', 'Choose Accept to start a new task. When the work is done, choose Complete. Your team can see the new status.')
    add('[title="Open chat"]', 'Chat about a task', 'Open this speech bubble to ask a question or share a file. Messages stay with this task.')
  } else {
    add('.desk-empty', 'When tasks arrive', personal
      ? 'Select a title for instructions and files. Choose Accept to begin, Complete to finish, or the speech bubble to chat.'
      : 'Select a task title to see instructions and files, edit it or move it to Archive. The speech bubble opens its chat.')
  }
  if (availability) add('.availability button', 'Check who’s available', 'Select this count to see who is available, travelling or on leave. Open a person’s status for details.')
  if (role === 'Unit Head') {
    visit('monitor', 'Monitor your unit', 'Use Monitor for your team’s assignments. Your own work stays in Tasks.')
    add('.work-source', 'Check the sender', 'Switch between From director, Records and My dispatches. Open My dispatches to edit or discuss tasks you sent.')
  }
  if (['Director', 'Records', 'Unit Head'].includes(role)) {
    add('.dispatch-action', 'Dispatch a task', 'Choose Dispatch to create assignments. The next steps preview the form without submitting it.')
    add('#task-title', 'Name the task', 'Enter a short title that tells the recipient what to do. Include enough detail to find it in search.', 'dispatch')
    add('.dispatch-people input[type=search]', 'Choose recipients', 'Search by name or unit, then check each recipient. Each person gets a separate assignment. Review any availability warnings.', 'dispatch')
    add('#task-date', 'Set a deadline', 'Choose the date and time if a deadline applies. Add priority and routing instructions below as needed.', 'dispatch')
    add('[data-tour="attachments"]', 'Include supporting files', 'Use Photos or Attach files to add documents. Check the selection and remove any unwanted files before sending.', 'dispatch')
    add('.dispatch-form > button.btn-primary', 'Review and send', 'Check the recipient count on Dispatch. The button becomes available after you choose someone. Review the details before sending.', 'dispatch')
  }
  visit('calendar', 'Plan your calendar', role === 'Director'
    ? 'Move between months with the arrows. Choose Today to return to your personal reminders.'
    : 'Move between months with the arrows. Choose Today to return to your deadlines and reminders.')
  add('.day-cell[aria-pressed=true]', 'Choose a date', 'Select a day to see its details. The outlined date is selected. On a phone, scroll down to see that day’s items.')
  add('[data-tour="new-reminder"]', 'Add a reminder', 'Choose Add New for today or a future date. Pick Normal, Travel or Leave, enter the details and save.')
  visit('announcements', 'Read announcements', 'Open an announcement to read the full message and view attachments. Check Archived for older notices.')
  if (role !== 'Employee') add('[aria-label="New announcement"]', 'Send an announcement', 'Choose New, enter a title and message, then select the audience. Choose Post announcement and check Sent.')
  if (office) {
    visit('archive', 'Find archived work', 'Tasks moved out of Monitor are kept here. Archiving keeps the task and its history.')
    add('.archive-filter .task-search label', 'Search and restore', 'Search for an archived task. Select its checkbox and choose Restore to return it to Monitor. Permanent deletion cannot be undone.')
  }
  if (role === 'Director' || role === 'Administrator') {
    visit('users', 'Manage staff access', 'Open Users to review registrations, staff roles and account status.')
    add('.people-filters button:first-child', 'Review pending accounts', 'Choose Pending, verify the staff details and open the person’s actions menu to approve access. Use Active to manage existing accounts.')
  }
  add('.desk-schedule', 'Travel and leave', 'Open the calendar icon in the header to review scheduled travel and leave before planning work.')
  add('[aria-label="Notifications"]', 'Check notifications', 'Open the bell for task, chat and Android update alerts. Select an alert to open the work or start an update.')
  visit('profile', 'Your profile', 'Select your photo or initials to update your details, manage availability, open Settings or sign out.')
  add('[data-tour="presence"]', 'Set your availability', 'Choose Schedule Travel or Schedule Leave and confirm the dates. Switching back to Available can clear your schedules.')
  add('[data-tour="profile-photo"]', 'Your profile photo', 'Choose a JPG, PNG or WebP photo up to 10 MB. Check the square preview and select Save photo.')
  add('[data-tour="settings"]', 'Open Settings', 'Open Settings to edit your personal details, manage notifications, check the Android version or replay this tour.')
  add('[data-tour="save-profile"]', 'Save your details', 'In Personal details, check your name, office and designation. Select Save changes to apply your edits.', 'settings')
  if (phone) add('[data-tour="android-alerts"]', 'Android alerts', 'Turn on Tasks or Chat and allow Android notifications. Use Send a test alert to check this phone.', 'settings')
  else if (desktop) add('[aria-label="Desktop alerts"]', 'Desktop alerts', 'Turn on Desktop alerts and allow notifications in this browser. You can switch the sound on or off separately.', 'settings')
  else add('[aria-label="Notification sound"]', 'Notification sound', 'Use this switch to play a chime when new alerts arrive. Preview sound lets you hear it.', 'settings')
  if (widget) add('[data-tour="widget"]', 'Home screen widget', 'Turn on Show my tasks, then tap Add to home screen. The widget cycles through your next five open tasks. Tap the arrow to refresh.', 'settings')
  add('[data-tour="tour-settings"]', 'You’re ready', 'Use Start tour anytime in Settings. Turn on the option below to repeat the tour at each sign-in on this device.', 'settings')
  return steps
}
