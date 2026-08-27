const GRADIENTS = [
  ['#6d28d9', '#db2777'],
  ['#0891b2', '#22c55e'],
  ['#ea580c', '#f59e0b'],
  ['#2563eb', '#7c3aed'],
  ['#db2777', '#f97316'],
  ['#16a34a', '#0891b2'],
]

// Deterministic so the same product always gets the same placeholder color,
// without needing a real product photo.
export function thumbGradient(seed) {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  const [a, b] = GRADIENTS[hash % GRADIENTS.length]
  return { '--hue-a': a, '--hue-b': b }
}
