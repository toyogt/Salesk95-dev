export function piecesPerBox(product) {
  const match = String(product?.packSize || product?.pack || '').match(/^\s*(\d+)/)
  return Math.max(1, Number.parseInt(match?.[1] || '1', 10))
}

export function parseQuantityExpression(expression) {
  const source = String(expression ?? '').trim()
  if (!source) return null
  if (!/^[0-9+\-*/().\s]+$/.test(source)) throw new Error('Use a whole-number quantity or calculation such as 12/2 or 2*6.')
  let index = 0
  const skipSpace = () => { while (/\s/.test(source[index] || '')) index++ }
  const parseFactor = () => {
    skipSpace()
    if (source[index] === '(') {
      index++
      const value = parseExpression()
      skipSpace()
      if (source[index++] !== ')') throw new Error('Check the parentheses in the quantity calculation.')
      return value
    }
    const match = source.slice(index).match(/^\d+(?:\.\d+)?/)
    if (!match) throw new Error('Enter a valid quantity calculation.')
    index += match[0].length
    return Number(match[0])
  }
  const parseTerm = () => {
    let value = parseFactor()
    for (;;) {
      skipSpace()
      const operator = source[index]
      if (operator !== '*' && operator !== '/') return value
      index++
      const right = parseFactor()
      value = operator === '*' ? value * right : value / right
    }
  }
  const parseExpression = () => {
    let value = parseTerm()
    for (;;) {
      skipSpace()
      const operator = source[index]
      if (operator !== '+' && operator !== '-') return value
      index++
      const right = parseTerm()
      value = operator === '+' ? value + right : value - right
    }
  }
  const value = parseExpression()
  skipSpace()
  if (index !== source.length || !Number.isSafeInteger(value) || value < 0) throw new Error('Use a non-negative whole-number quantity or calculation.')
  return value
}

export function parseErpInvoice(jsonText, distributors, products) {
  const invoice = JSON.parse(jsonText)
  const gstin = String(invoice?.billing_address_gstin || invoice?.customer_gstin || '').trim().toUpperCase()
  if (!gstin) throw new Error('The ERP invoice does not include a customer GSTIN.')
  if (!Array.isArray(invoice.items)) throw new Error('The ERP invoice has no items array.')
  const distributor = distributors.find((item) => String(item.gstin || '').trim().toUpperCase() === gstin)
  return {
    name: invoice.name || 'ERP invoice',
    date: invoice.posting_date || '',
    gstin,
    distributorId: distributor?.id || '',
    items: invoice.items.map((item) => {
      const erpItemId = String(item.item_code || '').trim()
      const product = products.find((entry) => String(entry.erpItemId || '').trim() === erpItemId)
      return { erpItemId, name: item.item_name || erpItemId, pieces: Number(item.qty) || 0, productId: product?.id || '' }
    }),
  }
}

export function calculateStockMove(currentBalance, enteredValue, type) {
  const quantity = parseQuantityExpression(enteredValue)
  if (quantity === null) return null
  const current = Number(currentBalance) || 0
  const nextBalance = type === 'IN' ? current + quantity : type === 'OUT' ? current - quantity : quantity
  if (type === 'OUT' && quantity > current) throw new Error(`Only ${current} units are available.`)
  return { previousBalance: current, nextBalance, delta: nextBalance - current }
}

export function supplyPlan(boxes, reserve, reorderLevel) {
  const current = Math.max(0, Number(boxes) || 0)
  const committed = Math.max(0, Number(reserve) || 0)
  const projected = Math.max(0, current - committed)
  const ratio = current > 0 ? committed / current : committed > 0 ? 1 : 0
  const plan = (committed > 0 && ratio >= 0.7) || projected <= Number(reorderLevel || 0)
    ? 'Supply now'
    : ratio >= 0.5 || projected <= Number(reorderLevel || 0) * 2
      ? 'Watch'
      : 'Healthy'
  return { projected, plan }
}
