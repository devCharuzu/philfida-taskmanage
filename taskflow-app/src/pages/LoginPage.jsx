import { administratorID } from '../lib/administrator'
import AccountRecovery from '../components/AccountRecovery'
import { Link } from 'react-router-dom'
import { android, pilot } from '../lib/platform'
import { passwordHint } from '../lib/enrollment'
import { useState, useEffect, useRef } from 'react'
import { useStore } from '../store/useStore'
import { supabase, stagingGoogleEnabled } from '../lib/supabase'
import { loginUser, registerUser, signInWithGoogle, handleGoogleCallback, REGIONS } from '../lib/api'
import { validateForm } from '../lib/errorHandler'

const regions = pilot ? ['Region XIII'] : REGIONS

export default function LoginPage() {
  const [tab, setTab] = useState('login')
  const [recover, setRecover] = useState(false)
  const [loginId, setLoginId] = useState('')
  const [loginPass, setLoginPass] = useState('')
  const [googleRegion, setGoogleRegion] = useState(regions[0])
  const [rememberMe, setRememberMe] = useState(false)
  const [showPass, setShowPass] = useState(false)
  const [regId, setRegId] = useState('')
  const [regName, setRegName] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regRegion, setRegRegion] = useState(regions[0])
  const [showApprovalInfo, setShowApprovalInfo] = useState(false)
  const [regPass, setRegPass] = useState('')
  const [regConfirmPass, setRegConfirmPass] = useState('')
  const [showRegPass, setShowRegPass] = useState(false)
  const submitting = useRef(false)
  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [connectionError, setConnectionError] = useState(false)
  const [approvedToast, setApprovedToast] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [googleEnabled, setGoogleEnabled] = useState(pilot ? null : true)
  useEffect(() => {
    if (!pilot) return
    const request = new AbortController()
    stagingGoogleEnabled(request.signal).then(setGoogleEnabled).catch(() => {
      if (!request.signal.aborted) setGoogleEnabled(false)
    })
    return () => request.abort()
  }, [])

  const setSession = useStore(s => s.setSession)
  const oauthHandledRef = useRef(false)

  // Check Supabase connection on component mount
  useEffect(() => {
    const checkConnection = async () => {
      try {
        // Not select('count'): aggregates need table-wide SELECT, which is
        // revoked by design. A granted column proves reachability just as well.
        const { error } = await supabase.from('Users').select('ID').limit(1)
        setConnectionError(Boolean(error))
      } catch {
        setConnectionError(true)
      }
    }

    checkConnection()
  }, [])

  // Load remembered credentials
  useEffect(() => {
    const savedId = localStorage.getItem('philfida_remember_id')
    if (savedId) {
      setLoginId(savedId)
      setRememberMe(true)
    }
  }, [])

  // Both clients exchange a single code with the original PKCE verifier.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const hash = new URLSearchParams(window.location.hash.slice(1))
    if (!params.has('code') && !params.has('error') && !hash.has('access_token') && !hash.has('error')) return
    if (oauthHandledRef.current) return
    oauthHandledRef.current = true
    const code = params.getAll('code').length === 1 && !params.has('error') && !window.location.hash
      ? params.get('code') : null
    window.history.replaceState({}, document.title, '/')
    setGoogleLoading(true)
    async function finish() {
      const result = await handleGoogleCallback(code)
      if (result.error === 'pending') {
        setReceipt(result.receipt || null)
        setSuccess('Your Google account is pending regional approval. Sign in again after approval.')
      } else if (result.error === 'deactivated') {
        setError('Your account has been deactivated. Contact the Director.')
      } else if (result.error === 'region_unavailable') {
        setError('This region has no active reviewer to approve new accounts.')
      } else if (result.error) {
        setError('Google sign-in could not be verified. Contact your Director.')
      } else {
        const { user } = result
        setSession({ ...user, _needsProfileSetup: !user.Designation && !user.Unit && !user.Office }, true)
      }
    }
    finish().catch(() => setError('Google sign-in was cancelled or expired. Please try again.'))
      .finally(() => setGoogleLoading(false))
  }, [])

  useEffect(() => {
    const dismissed = () => setGoogleLoading(false)
    window.addEventListener('browser-dismissed', dismissed)
    return () => window.removeEventListener('browser-dismissed', dismissed)
  }, [])

  // ── Manual login ────────────────────────────────────────────
  async function handleLogin(e) {
    e.preventDefault()
    if (submitting.current || googleLoading) return
    setLoading(true); setError(''); setSuccess('')

    // Validate form
    const validation = validateForm(
      { loginId, loginPass },
      {
        loginId: { required: true, label: 'Employee ID No.' },
        loginPass: { required: true, label: 'Password', minLength: 1 }
      }
    )

    if (!validation.isValid) {
      setError(Object.values(validation.errors)[0])
      setLoading(false)
      return
    }

    submitting.current = true
    try {
      // Staff IDs are unique. Resolve the region only after verifying the password.
      if (administratorID(loginId) && loginPass === 'password') {
        setLoginPass('')
        setRecover(true)
        return
      }
      const result = await loginUser(loginId, loginPass, pilot ? regions[0] : null)

      if (result.error === 'invalid_credentials') {
        setError('Invalid Employee ID No. or Password.')
        return
      }
      if (result.error === 'pending') {
        setError('Your account is pending approval by your Director or Administrator. Please sign in again after approval.')
        return
      }
      if (result.error === 'deactivated') {
        setError('Your account has been deactivated. Contact the Director.')
        return
      }
      if (result.error) {
        setError('Login failed. Please try again.')
        return
      }

      // Handle Remember Me
      if (rememberMe) {
        localStorage.setItem('philfida_remember_id', loginId)
      } else {
        localStorage.removeItem('philfida_remember_id')
      }

      // Both sign-in methods start the same role-specific workspace.
      setSession(result.user, true)
    } catch (error) {
      setError(error.message || 'Login failed. Please try again.')
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  // ── Google sign in ──────────────────────────────────────────
  async function handleGoogleSignIn() {
    if (submitting.current || googleLoading) return
    setGoogleLoading(true); setError('')
    try {
      await signInWithGoogle(googleRegion)
    } catch (e) {
      setError(`Could not connect to Google. ${e?.message || ''} Please try again.`)
      setGoogleLoading(false)
    }
  }

  // ── Register ────────────────────────────────────────────────
  async function handleRegister(e) {
    e.preventDefault()
    if (submitting.current || googleLoading) return
    if (!regId.trim() || !regName.trim() || !regPass || !regRegion) { setError('All fields are required.'); return }
    if (regEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) { setError('Please enter a valid email address.'); return }
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(regId.trim())) { setError('Use letters, numbers, underscores or hyphens in your employee ID.'); return }
    if (passwordHint(regPass)) { setError(passwordHint(regPass)); return }
    if (regPass !== regConfirmPass) { setError('Passwords do not match.'); return }
    setLoading(true); setError(''); setSuccess('')
    submitting.current = true
    try {
      const result = await registerUser({ id: regId, name: regName, email: regEmail, pass: regPass, region: regRegion })
      if (result.error === 'pending') {
        setReceipt(result.receipt)
        setSuccess('Registration submitted. A regional Director or Administrator must approve your account before you can sign in.')
        setLoginId(regId.trim())
        setLoginPass('')
        setTab('login')
        setRegId(''); setRegName(''); setRegEmail(''); setRegPass(''); setRegConfirmPass('')
      } else if (result.error === 'exists') {
        setError('This Employee ID No. or Email is already registered.')
      } else if (result.error === 'region_unavailable') {
        setError('This region has no active reviewer to approve new accounts.')
      } else {
        setError('Check your registration details and try again.')
      }
    } catch (error) { setError('Registration failed. Please try again.') }
    finally { submitting.current = false; setLoading(false) }
  }

  function switchTab(t) {
    setTab(t)
    setError('')
    setSuccess('')
    requestAnimationFrame(() => document.getElementById('auth-title')?.focus())
  }

  // Only the registering browser has the temporary receipt. Never subscribe to the staff table.
  useEffect(() => {
    if (!receipt) return
    let stopped = false
    const until = Date.now() + 30 * 60_000
    let timeout
    async function check() {
      if (stopped || Date.now() >= until) return
      try {
        if (!document.hidden) {
          const { data, error } = await supabase.rpc('taskflow_approved', { p_receipt: receipt })
          if (stopped) return
          if (!error && data === true) {
            setApprovedToast(true)
            setError('')
            setSuccess('Your account has been approved. You can now sign in.')
            setReceipt(null)
            return
          }
        }
      } catch { /* retry while the receipt is valid */ }
      if (!stopped) timeout = setTimeout(check, 15000)
    }
    timeout = setTimeout(check, 15000)
    return () => { stopped = true; clearTimeout(timeout) }
  }, [receipt])

  if (googleLoading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center bg-green-900"
        role="status"
        aria-live="polite"
      >
        <div className="text-center px-4">
          <div className="w-12 h-12 border-3 border-white/20 border-t-white rounded-full animate-spin mx-auto mb-5" style={{ borderWidth: 3 }} />
          <h2 className="text-white font-semibold text-lg">Signing in with Google</h2>
          <p className="text-green-200 text-sm mt-1.5">Verifying your account...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-layout">
      {/* ── ACCOUNT APPROVED TOAST (private receipt) ── */}
      {approvedToast && (
        <div role="status" className="fixed top-4 right-4 z-toast max-w-sm w-full bg-green-900 text-white rounded-xl shadow-lg border border-green-800/60 p-4 animate-in-right flex items-start gap-3">
          <div className="w-9 h-9 bg-white/10 rounded-lg flex items-center justify-center flex-shrink-0 border border-white/20 text-green-400">
            <i className="bi bi-patch-check-fill text-lg leading-none" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-xs leading-tight uppercase tracking-wider text-green-400">Account Approved</p>
            <p className="text-[11px] text-green-100 font-medium mt-1 leading-relaxed">
              Your account has been approved by your Director or Administrator. You can now sign in with your credentials.
            </p>
          </div>
          <button onClick={() => setApprovedToast(false)} className="text-green-300 hover:text-white flex-shrink-0" aria-label="Dismiss">
            <i className="bi bi-x-lg text-sm" aria-hidden="true" />
          </button>
        </div>
      )}


      <header className="auth-brand">
        <div className="agency">
          <img src="/philfida-seal.webp" width="62" height="62" alt="PhilFIDA" />
          <div><span>Republic of the Philippines</span>Philippine Fiber Industry<br />Development Authority</div>
        </div>
        <div className="auth-wordmark">
          <h1>Task<span>Flow</span></h1>
          <p>Task Management System</p>
        </div>
        <FlowLines />
        <small>© {new Date().getFullYear()} PhilFIDA</small>
      </header>

      <main className="auth-main">
        <div className="auth-form" key={tab}>
          {tab !== 'login' && <button className="auth-link auth-back" onClick={() => switchTab('login')}><i className="bi bi-arrow-left" aria-hidden="true" /> Back to sign in</button>}
          <h2 id="auth-title" tabIndex={-1}>{tab === 'login' ? 'Welcome back' : tab === 'google' ? 'Sign in with Google' : 'Create an account'}</h2>
          <p className="auth-intro">{pilot ? 'Staging · Use test accounts only. Region XIII.' : tab === 'login' ? 'Sign in to your PhilFIDA workspace.' : tab === 'google' ? 'Select your region. This is only used for new accounts.' : 'Submit your details for regional approval.'}</p>

                {/* Alerts */}
                {connectionError && (
                  <div role="alert" className="bg-red-50 border border-red-200/60 text-red-800 rounded-2xl p-4 mb-2 shadow-sm">
                    <div className="flex items-start gap-3">
                      <i className="bi bi-exclamation-triangle-fill flex-shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                      <div className="text-sm leading-relaxed">
                        We couldn’t reach TaskFlow. Check your connection and try again.{' '}
                        <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>Retry</button>
                      </div>
                    </div>
                  </div>
                )}
                {error && (
                  <div role="alert" className="flex items-start gap-3 bg-red-50 border border-red-200/60 text-red-800 text-sm rounded-2xl px-4 py-3.5 mb-2 shadow-sm">
                    <i className="bi bi-exclamation-triangle-fill text-red-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="font-semibold">{error}</span>
                  </div>
                )}
                {success && (
                  <div role="status" className="flex items-start gap-3 bg-green-50 border border-green-200/60 text-green-950 text-sm rounded-2xl px-4 py-3.5 mb-2 shadow-sm">
                    <i className="bi bi-check-circle-fill text-green-700 flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="font-semibold">{success}</span>
                  </div>
                )}


          {tab === 'google' && (
            <div className="space-y-5">
              <label className="block">Assigned region
                <select className="mt-2" value={googleRegion} onChange={e => setGoogleRegion(e.target.value)}>
                  {regions.map(r => <option key={r}>{r}</option>)}
                </select>
              </label>
              <button className="btn-primary-gradient w-full" onClick={handleGoogleSignIn} disabled={googleLoading}>
                Continue to Google <i className="bi bi-arrow-up-right" aria-hidden="true" />
              </button>
            </div>
          )}

          {tab === 'login' && (
            <div id="panel-login">
                    {/* Manual login form */}
                    <form onSubmit={handleLogin} className="space-y-4">
                      <div>
                        <label htmlFor="login-id" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Employee ID or username</label>
                        <div className="relative">
                          <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                            <i className="bi bi-person text-base" aria-hidden="true" />
                          </div>
                          <input
                            id="login-id"
                            type="text"
                            className="with-icon"
                            placeholder="Employee ID or username"
                            value={loginId}
                            onChange={e => setLoginId(e.target.value)}
                            autoComplete="username"
                            required
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="login-pass" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Password</label>
                        <div className="relative">
                          <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                            <i className="bi bi-lock text-base" aria-hidden="true" />
                          </div>
                          <input
                            id="login-pass" autoComplete="current-password"
                            className="with-icon"
                            type={showPass ? 'text' : 'password'}
                            placeholder="Enter your password"
                            value={loginPass}
                            onChange={e => setLoginPass(e.target.value)}
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowPass(!showPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 rounded-md p-1.5 transition-colors"
                            aria-label={showPass ? "Hide password" : "Show password"}
                          >
                            <i className={`bi bi-${showPass ? 'eye-slash' : 'eye'} text-sm`} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 auth-options">
                        <label htmlFor="remember-me" className="flex items-center gap-2.5 cursor-pointer group">
                          <div className="relative flex items-center justify-center">
                            <input
                              id="remember-me"
                              type="checkbox"
                              className="peer appearance-none w-5 h-5 rounded-md border border-slate-300 checked:border-green-600 checked:bg-green-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 transition-all duration-200 cursor-pointer"
                              checked={rememberMe}
                              onChange={e => setRememberMe(e.target.checked)}
                            />
                            <i className="bi bi-check text-white text-sm absolute opacity-0 peer-checked:opacity-100 transition-opacity pointer-events-none" aria-hidden="true" />
                          </div>
                          <span className="text-sm text-slate-700 group-hover:text-slate-900 transition-colors font-semibold">Remember my ID</span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        className="btn-primary-gradient w-full"
                        disabled={loading}
                      >
                        {loading ? (
                          <span className="flex items-center justify-center gap-2">
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            Signing in...
                          </span>
                        ) : (
                          <>Sign in <i className="bi bi-arrow-right" aria-hidden="true" /></>
                        )}
                      </button>
                    </form>
                    <button type="button" className="text-xs font-semibold text-green-800 w-full mt-3 py-1"
                      onClick={() => setRecover(true)}>Activate account or reset password</button>
                    {recover && <AccountRecovery initialID={loginId} onClose={() => setRecover(false)}
                      onSuccess={id => { setRecover(false); setLoginId(id); setLoginPass(''); setError(''); setSuccess('Password saved. Sign in with your new password.') }} />}

              <div className="auth-rule">or</div>
                    <button
                      type="button" onClick={() => switchTab('google')}
                      disabled={googleLoading || !googleEnabled}
                      className="auth-google disabled:opacity-60"
                    >
                      <svg width="20" height="20" viewBox="0 0 48 48" fill="none" aria-hidden="true">
                        <path d="M47.532 24.552c0-1.636-.147-3.2-.42-4.704H24v8.898h13.204c-.568 3.072-2.292 5.676-4.884 7.42v6.168h7.908c4.624-4.26 7.304-10.54 7.304-17.782z" fill="#4285F4" />
                        <path d="M24 48c6.636 0 12.204-2.196 16.272-5.952l-7.908-6.168c-2.196 1.476-5.004 2.34-8.364 2.34-6.432 0-11.88-4.344-13.824-10.176H2.016v6.372C6.072 42.9 14.448 48 24 48z" fill="#34A853" />
                        <path d="M10.176 28.044A14.88 14.88 0 019.396 24c0-1.392.24-2.748.672-4.02v-6.372H2.016A23.988 23.988 0 000 24c0 3.876.936 7.548 2.016 10.392l8.16-6.348z" fill="#FBBC05" />
                        <path d="M24 9.54c3.624 0 6.876 1.248 9.432 3.696l7.08-7.08C36.192 2.196 30.636 0 24 0 14.448 0 6.072 5.1 2.016 13.608l8.16 6.372C12.12 13.884 17.568 9.54 24 9.54z" fill="#EA4335" />
                      </svg>
                      Continue with Google
                    </button>
                    {pilot && !googleEnabled && (
                      <p className="mt-2 text-center text-xs text-slate-600" role="status">
                        {googleEnabled === null ? 'Checking Google sign-in…' : 'Google sign-in is unavailable in staging. Use a test employee ID.'}
                      </p>
                    )}


              <div className="auth-swap">New to TaskFlow? <button className="auth-link" onClick={() => switchTab('register')}>Create an account</button></div>
              {!android && !pilot && <Link className="auth-link auth-android" to="/android">
                <i className="bi bi-android2" aria-hidden="true" /> Download TaskFlow for Android
              </Link>}
            </div>
          )}

          {tab === 'register' && (
            <div id="panel-register" className="space-y-5">
                    <div className="bg-amber-50/60 border border-amber-200/50 rounded-2xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowApprovalInfo(v => !v)}
                        aria-expanded={showApprovalInfo}
                        className="w-full flex items-center gap-3 p-4 text-left"
                      >
                        <i className="bi bi-info-circle-fill text-amber-600 flex-shrink-0 text-lg" aria-hidden="true" />
                        <p className="flex-1 font-bold text-xs sm:text-sm text-amber-950">How approval works</p>
                        <i className={`bi bi-chevron-down text-amber-600 text-xs flex-shrink-0 transition-transform duration-200 ${showApprovalInfo ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                      {showApprovalInfo && (
                        <p className="text-xs sm:text-sm text-amber-900 leading-relaxed font-medium px-4 pb-4 -mt-1 pl-11">
                          Your regional Director or Administrator reviews new accounts. Keep this page open for up to 30 minutes to see approval, or sign in again later.
                        </p>
                      )}
                    </div>

                    <form onSubmit={handleRegister} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="reg-name" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Full Name</label>
                          <input
                            id="reg-name" maxLength={120}
                            className="w-full"
                            placeholder="Juan dela Cruz"
                            value={regName}
                            onChange={e => setRegName(e.target.value)}
                            required
                          />
                        </div>

                        <div>
                          <label htmlFor="reg-id" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Employee ID No.</label>
                          <input
                            id="reg-id" maxLength={64}
                            className="w-full"
                            placeholder="e.g. 001"
                            value={regId}
                            onChange={e => setRegId(e.target.value)}
                            required
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="reg-email" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Email Address <span className="text-slate-400 font-normal lowercase">(optional)</span></label>
                        <input
                          id="reg-email"
                          className="w-full"
                          type="email"
                          placeholder="juan@gmail.com"
                          value={regEmail}
                          onChange={e => setRegEmail(e.target.value)}
                        />
                      </div>

                      <div>
                        <label htmlFor="reg-region" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Assigned Region</label>
                        <div className="relative">
                          <select
                            id="reg-region"
                            className="w-full"
                            value={regRegion}
                            onChange={e => setRegRegion(e.target.value)}
                            required
                          >
                            {regions.map(r => <option key={r} value={r}>{r}</option>)}
                          </select>
                          <div className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                            <i className="bi bi-chevron-down text-sm" aria-hidden="true" />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="reg-pass" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Password</label>
                        <div className="relative">
                          <input
                            id="reg-pass" autoComplete="new-password" minLength={8}
                            className="w-full"
                            type={showRegPass ? 'text' : 'password'}
                            placeholder="At least 8 characters"
                            value={regPass}
                            onChange={e => setRegPass(e.target.value)}
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPass(!showRegPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 rounded-md p-1.5 transition-colors"
                            aria-label={showRegPass ? "Hide password" : "Show password"}
                          >
                            <i className={`bi bi-${showRegPass ? 'eye-slash' : 'eye'} text-sm`} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="reg-confirm-pass" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Confirm Password</label>
                        <input
                          id="reg-confirm-pass" autoComplete="new-password"
                          className={`w-full px-4 py-3 bg-slate-50 border rounded-xl focus:outline-none focus:bg-white focus:ring-2 transition-all text-sm font-semibold text-slate-800 placeholder-slate-400 ${
                            regConfirmPass && regConfirmPass !== regPass
                              ? 'border-red-300 focus:ring-red-500/20 focus:border-red-500'
                              : 'border-slate-200 focus:ring-green-600/20 focus:border-green-600'
                          }`}
                          type={showRegPass ? 'text' : 'password'}
                          placeholder="Repeat password"
                          value={regConfirmPass}
                          onChange={e => setRegConfirmPass(e.target.value)}
                          required
                        />
                        {regConfirmPass && regConfirmPass !== regPass && (
                          <p className="text-[11px] text-red-600 font-semibold mt-1.5">Passwords do not match.</p>
                        )}
                      </div>

                      <button
                        type="submit"
                        className="btn-primary-gradient w-full"
                        disabled={loading}
                      >
                        {loading ? (
                          <span className="flex items-center justify-center gap-2">
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            Submitting...
                          </span>
                        ) : (
                          <span className="flex items-center justify-center gap-2">
                            <i className="bi bi-person-plus-fill" aria-hidden="true" />
                            Create Account
                          </span>
                        )}
                      </button>
                    </form>
                  </div>
                )}

        </div>
      </main>
    </div>
  )
}

// A single route connects dispatch, receipt and completion.
function FlowLines() {
  return (
    <svg className="flow-lines" viewBox="0 0 640 240" fill="none" aria-hidden="true">
      {Array.from({ length: 17 }, (_, i) => (
        <path key={i} transform={`translate(0 ${i * 5})`} stroke="currentColor" opacity={0.32 - i * 0.015}
          d="M-10 155H125C222 155 226 68 321 68H375C475 68 465 6 565 6H650" />
      ))}
      <path id="flow-route" stroke="#ffc550" strokeWidth="1.6" d="M-10 175H125C222 175 226 88 321 88H375C475 88 465 26 565 26H650" />
      <use href="#flow-route" className="flow-motion" />
      {[[125,175,'send'], [321,88,'inbox'], [565,26,'check2']].map(([x,y,icon]) => (
        <g key={icon} transform={`translate(${x} ${y})`}>
          <circle r="24" fill={icon === 'check2' ? '#ffc550' : '#064337'} stroke="#ffc550" strokeWidth="1.5" />
          <foreignObject x="-16" y="-16" width="32" height="32">
            <i className={`bi bi-${icon}`} />
          </foreignObject>
        </g>
      ))}
    </svg>
  )
}
