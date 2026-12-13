export const UNITS = [
  'Administrative and Management Unit',
  'Planning Unit',
  'Regulatory Unit',
  'Technical Assistance Unit',
  'Research Unit',
]

export const OFFICES = [
  'Office of the Director General',
  'Administrative Division',
  'Finance Division',
  'Planning Division',
  'Research & Development',
  'Operations Division',
  'Regional Office',
]

// Records staff may already have an office from their profile or a unit
// assigned by a Director. Keep both screens consistent for either case.
export function staffLocations(role, current) {
  const label = role === 'Director' ? 'Office' : role === 'Records' ? 'Unit / Office' : 'Unit'
  const choices = role === 'Director' ? OFFICES : role === 'Records' ? [...OFFICES, ...UNITS] : UNITS
  // Keep historical names visible until the Director chooses a replacement.
  return { label, options: current && !choices.includes(current) ? [...choices, current] : choices }
}
