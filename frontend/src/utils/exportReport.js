import { getAdminOrders, getAdminCustomers, getAdminProducts } from '../api/admin'

function sanitize(value) {
  if (value === null || value === undefined) return ''
  return String(value)
}

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

async function fetchAllPages(fetcher) {
  const results = []
  const seen = new Set()
  let page = await fetcher()
  let data = page || {}
  while (data) {
    results.push(...(data.results || []))
    if (!data.next || seen.has(data.next)) break
    seen.add(data.next)
    data = await fetcher(data.next)
  }
  return results
}

function money(value) {
  const n = Number(value)
  return Number.isNaN(n) ? '' : `$${n.toFixed(2)}`
}

function fmtDate(value) {
  if (!value) return ''
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString()
}

function csv(rows) {
  const escape = (v) => {
    const s = sanitize(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const keys = Object.keys(rows[0] || {})
  const head = keys.map(escape).join(',')
  const body = rows.map((r) => keys.map((k) => escape(r[k])).join(',')).join('\n')
  return `${head}\n${body}`
}

function excelHtml(rows, title) {
  const esc = (v) =>
    sanitize(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const keys = Object.keys(rows[0] || {})
  const head = `<tr>${keys.map((k) => `<th>${esc(k)}</th>`).join('')}</tr>`
  const body = rows
    .map((r) => `<tr>${keys.map((k) => `<td>${esc(r[k])}</td>`).join('')}</tr>`)
    .join('')
  return (
    `<html xmlns:o="urn:schemas-microsoft-com:office:office" ` +
    `xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">` +
    `<head><meta charset="UTF-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook>` +
    `<x:ExcelWorksheets><x:ExcelWorksheet>` +
    `<x:Name>${esc(title)}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>` +
    `</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head>` +
    `<body><table border="1">${head}${body}</table></body></html>`
  )
}

export async function exportOrders() {
  const list = await fetchAllPages(getAdminOrders)
  const rows = list.map((o) => ({
    'Order ID': o.id,
    'Customer': o.user_email,
    'Date': fmtDate(o.created_at),
    'Status': o.status,
    'City': o.city,
    'Country': o.country,
    'Total': money(o.total),
  }))
  download('orders-report.csv', csv(rows), 'text/csv;charset=utf-8')
  return rows.length
}

export async function exportCustomers() {
  const list = await fetchAllPages(getAdminCustomers)
  const rows = list.map((c) => ({
    'ID': c.id,
    'Name': c.name,
    'Email': c.email,
    'Joined': fmtDate(c.date_joined),
    'Orders': c.order_count,
    'Total Spent': c.total_spent,
  }))
  download('customers-report.csv', csv(rows), 'text/csv;charset=utf-8')
  return rows.length
}

export async function exportProducts() {
  const list = await fetchAllPages(getAdminProducts)
  const rows = list.map((p) => ({
    'ID': p.id,
    'Name': p.name,
    'Price': money(p.price),
    'Stock': p.stock,
    'Active': p.active ? 'Yes' : 'No',
  }))
  download('products-report.csv', csv(rows), 'text/csv;charset=utf-8')
  return rows.length
}

export async function exportSalesSummary(stats) {
  const rows = (stats?.revenue_series || []).map((s) => ({
    'Date': s.date,
    'Revenue': money(s.revenue),
    'Orders': s.order_count,
  }))
  download('sales-summary.csv', csv(rows), 'text/csv;charset=utf-8')
  return rows.length
}

export async function exportOrdersExcel() {
  const list = await fetchAllPages(getAdminOrders)
  const rows = list.map((o) => ({
    'Order ID': o.id,
    'Customer': o.user_email,
    'Date': fmtDate(o.created_at),
    'Status': o.status,
    'City': o.city,
    'Country': o.country,
    'Total': money(o.total),
  }))
  download('orders-report.xls', excelHtml(rows, 'Orders'), 'application/vnd.ms-excel;charset=utf-8')
  return rows.length
}

export async function exportCustomersExcel() {
  const list = await fetchAllPages(getAdminCustomers)
  const rows = list.map((c) => ({
    'ID': c.id,
    'Name': c.name,
    'Email': c.email,
    'Joined': fmtDate(c.date_joined),
    'Orders': c.order_count,
    'Total Spent': c.total_spent,
  }))
  download('customers-report.xls', excelHtml(rows, 'Customers'), 'application/vnd.ms-excel;charset=utf-8')
  return rows.length
}
