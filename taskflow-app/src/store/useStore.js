import { create } from 'zustand'
import { offerTour } from '../lib/tour.js'

// Discard legacy snapshots, which could contain the employee's password.
// Profiles stay in memory and are restored only after server validation.
for (const storage of ['localStorage', 'sessionStorage']) {
  try { globalThis[storage]?.removeItem('philfida_session') } catch { /* unavailable */ }
}

const emptyGlobalData = () => ({ tasks: [], users: [], comments: [], notifications: [], history: [], availabilitySchedules: [] })

export const useStore = create((set) => ({
  session: null,
  signingOut: false,
  globalData: emptyGlobalData(),
  // Bumped once, in one place (useSync), whenever a genuinely new unread
  // notification arrives — NotificationBell watches this to trigger its
  // ring animation instead of re-detecting "new" itself.
  notifyPulse: 0,
  bumpNotifyPulse: () => set((state) => ({ notifyPulse: state.notifyPulse + 1 })),
  tourActive: false,
  setTourActive: tourActive => set({tourActive}),
  pendingTask: null,
  setPendingTask: pendingTask => set({pendingTask}),
  setSession: (session, signedIn = false) => set(state => ({
    session,
    ...(state.session?.ID !== session?.ID ? { globalData: emptyGlobalData(), pendingTask: null, tourActive: offerTour(session, signedIn) } : {}),
  })),
  clearSession: (signingOut = false) => set({ session: null, signingOut, tourActive:false, pendingTask: null, globalData: emptyGlobalData() }),
  setGlobalData: (data) => set((state) => ({
    globalData: typeof data === 'function' ? data(state.globalData) : data
  })),
  updateSession: (updates) => set((state) => ({
    session: state.session ? { ...state.session, ...updates } : null
  })),
}))
