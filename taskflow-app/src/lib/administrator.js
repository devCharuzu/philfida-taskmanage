const accounts = new Set([1,4,5,6,7,8,9,10,11,13].map(n => 'R' + n + 'dev'))

export function administratorID(value) {
  const match = /^r(\d{1,2}) ?dev$/i.exec(value?.trim() || '')
  const id = match && 'R' + match[1] + 'dev'
  return accounts.has(id) ? id : null
}
