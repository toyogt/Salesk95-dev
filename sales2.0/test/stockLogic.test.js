import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateStockMove, parseErpInvoice, parseQuantityExpression, piecesPerBox, supplyPlan } from '../src/stockLogic.js'

test('stock quantities preserve the legacy whole-number calculation inputs', () => {
  assert.equal(parseQuantityExpression('12/2'), 6)
  assert.equal(parseQuantityExpression('(2+4)*3'), 18)
  assert.equal(calculateStockMove(10, '2*3', 'IN').nextBalance, 16)
  assert.equal(calculateStockMove(10, '12/2', 'OUT').nextBalance, 4)
  assert.equal(calculateStockMove(10, '8', 'RECONCILE').delta, -2)
  assert.throws(() => parseQuantityExpression('1/2'), /whole-number/)
  assert.throws(() => parseQuantityExpression('globalThis.process.exit()'), /whole-number quantity or calculation/)
  assert.throws(() => calculateStockMove(4, '5', 'OUT'), /Only 4 units are available/)
})

test('ERP invoices match the customer GSTIN and ERP product code', () => {
  const parsed = parseErpInvoice(JSON.stringify({
    name: 'INV-100',
    posting_date: '2026-12-21',
    billing_address_gstin: ' 22ABCDE1234F1Z5 ',
    items: [{ item_code: 'ERP-1', item_name: 'Classic Mix', qty: 24 }, { item_code: 'UNKNOWN', qty: 4 }],
  }), [{ id: 'D1', gstin: '22abcde1234f1z5' }], [{ id: 'P1', erpItemId: 'ERP-1', packSize: '12 pieces' }])
  assert.equal(parsed.distributorId, 'D1')
  assert.equal(parsed.items[0].productId, 'P1')
  assert.equal(parsed.items[1].productId, '')
  assert.equal(piecesPerBox({ packSize: '12 pieces' }), 12)
  assert.equal(piecesPerBox({ pack: '200 g' }), 200)
  assert.throws(() => parseErpInvoice('{"items":[]}', [], []), /GSTIN/)
})

test('supply plan accounts for reservations and reorder points', () => {
  assert.deepEqual(supplyPlan(100, 20, 10), { projected: 80, plan: 'Healthy' })
  assert.deepEqual(supplyPlan(100, 55, 10), { projected: 45, plan: 'Watch' })
  assert.deepEqual(supplyPlan(100, 75, 10), { projected: 25, plan: 'Supply now' })
  assert.deepEqual(supplyPlan(12, 2, 10), { projected: 10, plan: 'Supply now' })
})
