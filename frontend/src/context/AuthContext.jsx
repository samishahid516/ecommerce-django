import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import * as accountApi from '../api/account'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')

  const loadProfile = useCallback(() => {
    setStatus('loading')
    return accountApi
      .getProfile()
      .then((profile) => {
        setUser(profile)
        setStatus('ready')
      })
      .catch((error) => {
        if (error.status === 401) {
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
    <AuthContext.Provider value={{ user, status, register, login, logout }}>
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
