import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { useAuth } from '../context/AuthContext'
import RequireStaff from './RequireStaff'

vi.mock('../context/AuthContext')

function renderAtAdmin() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <Routes>
        <Route
          path="/admin"
          element={
            <RequireStaff>
              <p>Admin content</p>
            </RequireStaff>
          }
        />
        <Route path="/admin/login" element={<p>Admin login page</p>} />
        <Route path="/" element={<p>Home page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireStaff', () => {
  it('redirects to /admin/login when signed out', () => {
    useAuth.mockReturnValue({ user: null, status: 'ready' })

    renderAtAdmin()

    expect(screen.getByText('Admin login page')).toBeInTheDocument()
  })

  it('redirects to / when signed in but not staff', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami', is_staff: false }, status: 'ready' })

    renderAtAdmin()

    expect(screen.getByText('Home page')).toBeInTheDocument()
  })

  it('renders children when signed in and staff', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami', is_staff: true }, status: 'ready' })

    renderAtAdmin()

    expect(screen.getByText('Admin content')).toBeInTheDocument()
  })
})
