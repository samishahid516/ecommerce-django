import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as adminApi from '../api/admin'
import AdminProductFormPage from './AdminProductFormPage'

vi.mock('../api/admin')

function renderNewProductForm() {
  return render(
    <MemoryRouter initialEntries={['/admin/products/new']}>
      <Routes>
        <Route path="/admin/products/new" element={<AdminProductFormPage />} />
        <Route path="/admin/products" element={<p>Products list</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderEditProductForm() {
  return render(
    <MemoryRouter initialEntries={['/admin/products/7/edit']}>
      <Routes>
        <Route path="/admin/products/:id/edit" element={<AdminProductFormPage />} />
        <Route path="/admin/products" element={<p>Products list</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminProductFormPage', () => {
  it('creates a new product and navigates to the list', async () => {
    adminApi.createAdminProduct.mockResolvedValue({ id: 1 })

    renderNewProductForm()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Widget' } })
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '9.99' } })
    fireEvent.change(screen.getByLabelText('Stock'), { target: { value: '5' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(adminApi.createAdminProduct).toHaveBeenCalled()
    const formData = adminApi.createAdminProduct.mock.calls[0][0]
    expect(formData.get('name')).toBe('Widget')
    expect(formData.get('price')).toBe('9.99')
    expect(await screen.findByText('Products list')).toBeInTheDocument()
  })

  it('loads and edits an existing product', async () => {
    adminApi.getAdminProduct.mockResolvedValue({
      id: 7, name: 'Widget', slug: 'widget', description: '', price: '9.99',
      stock: 5, active: true, image: null,
    })
    adminApi.updateAdminProduct.mockResolvedValue({ id: 7 })

    renderEditProductForm()

    expect(await screen.findByDisplayValue('Widget')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Stock'), { target: { value: '10' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(adminApi.updateAdminProduct).toHaveBeenCalledWith('7', expect.any(FormData))
    const formData = adminApi.updateAdminProduct.mock.calls[0][1]
    expect(formData.get('stock')).toBe('10')
    expect(await screen.findByText('Products list')).toBeInTheDocument()
  })

  it('does not send stock (or any other unchanged field) when only description was edited', async () => {
    adminApi.getAdminProduct.mockResolvedValue({
      id: 7, name: 'Widget', slug: 'widget', description: 'Old description', price: '9.99',
      stock: 5, active: true, image: null,
    })
    adminApi.updateAdminProduct.mockResolvedValue({ id: 7 })

    renderEditProductForm()

    expect(await screen.findByDisplayValue('Widget')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'New description' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(adminApi.updateAdminProduct).toHaveBeenCalled()
    const formData = adminApi.updateAdminProduct.mock.calls.at(-1)[1]
    expect(formData.get('description')).toBe('New description')
    expect(formData.has('stock')).toBe(false)
    expect(formData.has('name')).toBe(false)
    expect(formData.has('price')).toBe(false)
    expect(formData.has('active')).toBe(false)
  })

  it('shows the backend error message on failure', async () => {
    adminApi.createAdminProduct.mockRejectedValue(
      new Error('A product with this slug already exists.'),
    )

    renderNewProductForm()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Widget' } })
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '9.99' } })
    fireEvent.change(screen.getByLabelText('Stock'), { target: { value: '5' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A product with this slug already exists.',
    )
  })
})
