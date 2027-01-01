import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSeedState} from '../src/data.js'
import {validateEntry} from '../src/opsModel.js'
import {packSize,checkQuantity,movementBalance} from '../src/stockQuantity.js'
import {checkpoints,cycleFor,stockSchedule,stockScore,reportsFor,reservations,inventoryKey,supplyRows,postSampleStock,deliverSampleOrders,orderAge} from '../src/stockCycle.js'

const today='2028-02-29',month='2028-02'
const sample=createSeedState()
const user=sample.users.find(u=>u.id==='U-003'),distributorId=user.distributors[0],productId='P-101'
const save=(input,records=[],person=user)=>validateEntry(input,person,null,records,today,()=>({access:'edit'}))
const count={kind:'stock',checkpoint:'closing',distributorId,lines:[{productId,qty:4,loose:7,size:12,book:84}]}
const move={kind:'movement',action:'Transfer',warehouse:'Depot A',reference:'TX-101',distributorId,productId,
  before:4,beforeLoose:7,book:4,boxes:1,loose:8,size:12}
const order={id:'ord1',distributorId,date:'2028-02-21',status:'Draft',fulfillment:'Distributor',lines:[{productId,qty:2}]}

test('calendar uses actual month ends and prevents early or future counts',()=>{
  assert.deepEqual(checkpoints(month).map(p=>p.due),['2028-02-01','2028-02-15','2028-02-29'])
  assert.equal(checkpoints('2027-02')[2].due,'2027-02-28')
  assert.equal(checkpoints('2026-04')[2].due,'2026-04-30')
  assert.throws(()=>save({...count,date:'2028-02-14',checkpoint:'mid'}),/not due/)
  assert.throws(()=>save({...count,date:'2028-02-26'}),/not due/)
  assert.throws(()=>save({...count,date:'2028-03-01'}),/Future/)
  assert.throws(()=>save({...count,date:'2027-02-29'}),/valid reporting/)
  assert.equal(stockSchedule(sample,[],sample.distributors.slice(0,1),'2027-01-01')[0].due,'2026-12-31')
})

test('weights are never treated as case sizes and loose quantities stay whole and normalized',()=>{
  assert.equal(packSize({pack:'200 g'}),null)
  assert.equal(packSize({pack:'250ml'}),null)
  assert.equal(packSize({pack:'12 x 200 ml'}),12)
  assert.equal(packSize({packSize:'24 pieces'}),24)
  assert.throws(()=>checkQuantity(2,1,null),/Confirm/)
  assert.throws(()=>checkQuantity(2,12,12),/fewer/)
  assert.throws(()=>checkQuantity(1.5,0,12),/whole/)
  assert.deepEqual(movementBalance(move),{qty:2,loose:11,size:12})
  assert.deepEqual(movementBalance({...move,action:'Receipt'}),{qty:6,loose:3,size:12})
  assert.throws(()=>movementBalance({...move,boxes:4}),/exceeds/)
})

test('partial reports, explicit zero and later SKU corrections do not inflate completion',()=>{
  const first=save(count)
  const correction=save({...count,lines:[{productId,qty:0}]})
  correction.updatedAt='2099-01-01T00:00:00Z'
  const partial=reportsFor([first,correction],distributorId)
  const point=cycleFor(sample,partial,distributorId,month,today)[2]
  assert.equal(point.counts.get(productId).qty,0)
  assert.equal(point.recorded,1)
  assert.equal(point.complete,false)
  const rest=save({...count,lines:sample.inventory.filter(i=>i.distributorId===distributorId && i.productId!==productId).map(i=>({productId:i.productId,qty:0}))})
  const full=[...partial,rest]
  assert.equal(cycleFor(sample,full,distributorId,month,today)[2].complete,true)
  assert.deepEqual(stockScore(sample,user,full,new Set([distributorId]),{from:month+'-01',to:today}),{complete:1,due:3})
  const historic=save({...count,date:month+'-15',checkpoint:'mid'})
  assert.equal(postSampleStock(sample,historic,today),sample)
  assert.equal(historic.lines[0].book,null)
})

test('territory, observer, duplicate reference, negative quantity and stale balances are guarded',()=>{
  assert.throws(()=>save({...move,distributorId:'other'}),/not assigned/)
  assert.throws(()=>save(move,[],{...user,roleId:'observer'}),/Write access/)
  assert.throws(()=>save({...move,loose:-1}),/non-negative/)
  const first=save(move)
  assert.throws(()=>save(move,[first]),/already been recorded/)
  assert.throws(()=>save({...move,reference:'TX2'},[first]),/Stock changed/)
  assert.throws(()=>postSampleStock(sample,first,today),/Stock changed/)
})

test('reservations use actual shipping distributor and exclude cancelled, self and already deducted orders',()=>{
  const held=reservations([order,{...order,status:'Pending',fulfilledByDistributorId:'other'},
    {...order,fulfillment:'Self Serving'},{...order,inventoryDeducted:true},{...order,status:'Cancelled'},{...order,status:'Delivered'}])
  assert.equal(held.get(inventoryKey(distributorId,productId)),2)
  assert.equal(held.get(inventoryKey('other',productId)),2)
  assert.equal(orderAge(order,today),8)
  assert.equal(orderAge({...order,deliveryDate:'2028-02-24'},today),3)
})

test('count, warehouse transfer and delivery change sample balances exactly once and preserve loose pieces',()=>{
  const first=save(count),transfer=save(move)
  const counted=postSampleStock({...sample,orders:[order]},first,today)
  const moved=postSampleStock(counted,transfer,today)
  const records=[first,transfer].map(r=>({...r,posted:true}))
  const summary=state=>supplyRows(state,records,distributorId,today).find(r=>r.id===productId)
  assert.equal(summary(moved).estimate,2)
  assert.equal(summary(moved).free,0)
  const delivery={...order,status:'Delivered',deliveryDate:today}
  const after=deliverSampleOrders(moved,[delivery],user,today)
  assert.equal(summary(after).estimate,0)
  assert.equal(summary(after).loose,11)
  assert.equal(summary(after).reserved,0)
  assert.equal(summary(after).suggested,24)
  assert.equal(after.inventoryTransactions[0].referenceId,'ord1')
  assert.throws(()=>deliverSampleOrders(after,[delivery],user,today),/no longer open/)
  const batch={...moved,orders:[order,{...order,id:'ord2'}]}
  assert.throws(()=>deliverSampleOrders(batch,[delivery,{...delivery,id:'ord2'}],user,today),/available/)
  assert.equal(summary(moved).estimate,2)
  assert.equal(summary(deliverSampleOrders(moved,[{...delivery,fulfillment:'Self Serving'}],user,today)).estimate,2)
})

test('field ledger follows later book movements and subtracts open orders without changing source inventory',()=>{
  const state={...sample,orders:[order]}
  const field=save(count)
  const row=supplyRows(state,[field],distributorId,today).find(r=>r.id===productId)
  assert.equal(row.estimate,4)
  assert.equal(row.free,2)
  assert.equal(row.suggested,22)
  assert.equal(state.inventory[0].onHand,84)
  const shifted={...state,inventory:state.inventory.map(i=>i.productId===productId?{...i,onHand:82}:i),orders:[]}
  assert.equal(supplyRows(shifted,[field],distributorId,today).find(r=>r.id===productId).free,2)
})
