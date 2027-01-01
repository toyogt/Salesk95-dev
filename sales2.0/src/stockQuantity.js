export function packSize(product) {
  const raw=String(product?.piecesPerBox || product?.packSize || product?.pack || '').trim()
  // A weight (e.g. 200 g) is not a carton size.
  const match=raw.match(/^(\d+)\s*(?:pcs?\.?|pieces?|units?|bottles?|packs?|x\s*\d.*)?$/i)
  return match && Number(match[1])>0 ? Number(match[1]) : null
}

export function checkQuantity(boxes,loose,size) {
  const valid=n=>Number.isSafeInteger(n) && n>=0
  if (!valid(boxes) || !valid(loose)) throw Error('Enter non-negative whole boxes and loose pieces.')
  if (size!=null && (!valid(size) || !size)) throw Error('Pieces per box must be a positive whole number.')
  if (loose && !size) throw Error('Confirm the pieces per box for loose stock.')
  if (loose && loose>=size) throw Error('Loose pieces must be fewer than one box. Add full boxes first.')
  if (!Number.isSafeInteger(boxes*(size||1)+loose)) throw Error('Check the stock quantity.')
}

export function movementBalance({before,beforeLoose=0,boxes,loose=0,size,action}) {
  checkQuantity(before,beforeLoose,size)
  checkQuantity(boxes,loose,size)
  if (!boxes && !loose) throw Error('Enter a quantity to move.')
  if (!['Receipt','Transfer'].includes(action)) throw Error('Choose a receipt or transfer.')
  const scale=size||1
  const pieces=before*scale+beforeLoose+(action==='Receipt'?1:-1)*(boxes*scale+loose)
  if (pieces<0) throw Error('This transfer exceeds the stock available at the distributor.')
  if (!Number.isSafeInteger(pieces)) throw Error('Check the stock quantity.')
  return {qty:Math.floor(pieces/scale),loose:pieces%scale,size:size||null}
}

export const quantityText = (boxes,loose=0) => boxes==null?'—':boxes+' bx'+(loose?' + '+loose+' pcs':'')
