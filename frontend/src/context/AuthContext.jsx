import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import * as accountApi from '../api/account'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const hasLoaded = useRef(false)

  // Only the first load shows the loading state. `loadProfile` is also
  // exposed as `refreshProfile` for re-fetching after a profile save, and a
  // refresh must not swap the page the user is looking at for a spinner.
  const loadProfile = useCallback(() => {
    if (!hasLoaded.current) {
      setStatus('loading')
    }
    return accountApi
      .getProfile()
      .then((profile) => {
        hasLoaded.current = true
        setUser(profile)
        setStatus('ready')
      })
      .catch((error) => {
        if (error.status === 401) {
          hasLoaded.current = true
          setUser(null)
          setStatus('ready')
        } else {
          setStatus('error')
        }
      })
  }, [])

  useEffect(() => {
    // Prime the CSRF cookie before anything can POST/PATCH/DELETE.
    // If priming fails, it's best-effort; still check auth state normally.
    accountApi.primeCsrfCookie().catch(() => {}).then(loadProfile)
  }, [loadProfile])

  const register = useCallback(
    (name, email, password) =>
      accountApi.register(name, email, password).then((profile) => {
        setUser(profile)
        return profile
      }),
    [],
  )

  const login = useCallback(
    (email, password) =>
      accountApi.login(email, password).then((profile) => {
        setUser(profile)
        return profile
      }),
    [],
  )

  const logout = useCallback(
    () =>
      accountApi.logout().then(() => {
        setUser(null)
      }),
    [],
  )

  return (
    <AuthContext.Provider
      value={{ user, status, register, login, logout, refreshProfile: loadProfile }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
