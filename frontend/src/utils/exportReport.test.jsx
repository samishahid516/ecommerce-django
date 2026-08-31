import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { getAdminOrders, getAdminCustomers } from '../api/admin'
import { exportOrders, exportCustomers, exportSalesSummary } from './exportReport'

vi.mock('../api/admin')

const downloads = []

beforeEach(() => {
  downloads.length = 0
  class BlobMock {
    constructor(parts) {
      downloads.push({ name: '', text: parts.join('') })
      this.size = parts.join('').length
    }
  }
  vi.stubGlobal('Blob', BlobMock)
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:mock'),
    revokeObjectURL: vi.fn(),
  })
  vi.spyOn(document, 'createElement').mockReturnValue({
    href: '',
    download: '',
    click: vi.fn(),
    style: {},
    setAttribute: vi.fn(),
  })
  vi.spyOn(document.body, 'appendChild').mockImplementation((el) => {
    if (downloads[downloads.length - 1]) downloads[downloads.length - 1].name = el.download
  })
  vi.spyOn(document.body, 'removeChild').mockReturnValue(document.createElement('div'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('exportOrders', () => {
  it('fetches all pages and downloads a CSV with headers', async () => {
    getAdminOrders
      .mockResolvedValueOnce({
        count: 2,
        next: 'http://localhost:8000/api/admin/orders/?page=2',
        results: [
          { id: 1, user_email: 'a@example.com', created_at: '2026-08-01T00:00:00Z', status: 'delivered', city: 'New York', country: 'USA', total: '10.00' },
        ],
      })
      .mockResolvedValueOnce({
        count: 2,
        next: null,
        results: [
          { id: 2, user_email: 'b@example.com', created_at: '2026-08-02T00:00:00Z', status: 'pending', city: 'Austin', country: 'USA', total: '20.00' },
        ],
      })

    await exportOrders()

    expect(getAdminOrders).toHaveBeenCalledTimes(2)
    expect(downloads).toHaveLength(1)
    expect(downloads[0].name).toBe('orders-report.csv')
    expect(downloads[0].text).toContain('Order ID,Customer,Date,Status,City,Country,Total')
    expect(downloads[0].text).toContain('1,a@example.com')
    expect(downloads[0].text).toContain('2,b@example.com')
  })
})

describe('exportCustomers', () => {
  it('downloads a customers CSV', async () => {
    getAdminCustomers.mockResolvedValue({
      count: 1,
      next: null,
      results: [
        { id: 1, name: 'Jane Doe', email: 'jane@example.com', date_joined: '2026-08-01T00:00:00Z', order_count: 3, total_spent: '$55.00' },
      ],
    })

    await exportCustomers()

    expect(downloads).toHaveLength(1)
    expect(downloads[0].name).toBe('customers-report.csv')
    expect(downloads[0].text).toContain('ID,Name,Email,Joined,Orders,Total Spent')
    expect(downloads[0].text).toContain('Jane Doe')
  })
})

describe('exportSalesSummary', () => {
  it('downloads a sales summary CSV from stats', async () => {
    const stats = {
      revenue_series: [
        { date: '2026-08-18', revenue: '748.44', order_count: 2 },
        { date: '2026-08-19', revenue: '1049.95', order_count: 5 },
      ],
    }

    await exportSalesSummary(stats)

    expect(downloads).toHaveLength(1)
    expect(downloads[0].name).toBe('sales-summary.csv')
    expect(downloads[0].text).toContain('Date,Revenue,Orders')
    expect(downloads[0].text).toContain('2026-08-18,$748.44,2')
  })
})
