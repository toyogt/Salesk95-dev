import { downloadCsv } from './csv.js'
import excel from '../../lib/xlsx.full.min.js?url'
import pdf from '../../lib/jspdf.umd.min.js?url'
import autoTable from '../../lib/jspdf.plugin.autotable.min.js?url'

const loaded = new Map()
function load(url) {
  if (!loaded.has(url)) loaded.set(url, new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = url
    script.onload = resolve
    script.onerror = () => {
      loaded.delete(url)
      script.remove()
      reject(new Error('Could not load the export library.'))
    }
    document.head.append(script)
  }))
  return loaded.get(url)
}

export async function exportReport(format, title, headers, rows) {
  const file = 'K95-' + title.replace(/[^a-z0-9]+/ig, '-') + '.' + format
  if (format==='png') {
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d')
    ctx.font='14px sans-serif'
    const widths=headers.map((h,i)=>Math.min(360,Math.max(110,...rows.slice(0,80).map(r=>ctx.measureText(String(r[i])).width+30),ctx.measureText(h).width+32)))
    const wrap=(s,w)=>{
      const lines=['']
      for(const letter of String(s)) {
        if(letter==='\n' || ctx.measureText(lines.at(-1)+letter).width>w-24) lines.push('')
        if(letter!=='\n') lines[lines.length-1]+=letter
      }
      return lines
    }
    const width=Math.max(480,widths.reduce((a,b)=>a+b,0))
    let height=96
    const cells=[]
    for(const row of rows) {
      const lines=row.map((v,i)=>wrap(v,widths[i]))
      const h=Math.max(...lines.map(v=>v.length))*20+16
      height+=h
      if (height>14000 || width>14000 || height*width>24000000) throw Error('Image too large. Narrow the selection or use Excel.')
      cells.push({lines,h})
    }
    canvas.width=width;canvas.height=height
    ctx.fillStyle='#123f35';ctx.fillRect(0,0,width,96);ctx.fillStyle='white';ctx.font='bold 22px sans-serif'
    ctx.fillText('K95  /  '+title,12,33)
    ctx.font='bold 14px sans-serif'
    let x=0,y=96
    headers.forEach((h,i)=>{ctx.fillText(h,x+12,75,widths[i]-20);x+=widths[i]})
    ctx.font='14px sans-serif'
    cells.forEach(({lines,h},i)=>{
      ctx.fillStyle=i%2?'#edf6f1':'white';ctx.fillRect(0,y,width,h);ctx.fillStyle='#16372f';x=0
      lines.forEach((values,j)=>{values.forEach((v,k)=>ctx.fillText(v,x+12,y+23+k*20));x+=widths[j]})
      y+=h
    })
    const a=document.createElement('a')
    a.download=file;a.href=canvas.toDataURL('image/png');a.click()
  } else if (format === 'csv') {
    downloadCsv(file, headers, rows.map(row => row.map(v =>
      typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" + v : v)))
  } else if (format === 'xlsx') {
    await load(excel)
    const { utils, writeFile } = window.XLSX
    const book = utils.book_new()
    const sheet = utils.aoa_to_sheet([headers, ...rows])
    sheet['!cols'] = headers.map((label, i) => ({ wch: Math.min(48,
      rows.slice(0, 100).reduce((max, r) => Math.max(max, String(r[i]).length + 2), label.length + 3)) }))
    sheet['!autofilter'] = { ref: sheet['!ref'] }
    utils.book_append_sheet(book, sheet, 'Sales')
    writeFile(book, file)
  } else {
    await load(pdf)
    await load(autoTable)
    const doc = new window.jspdf.jsPDF({ orientation: 'landscape' })
    doc.setFontSize(13)
    doc.text('K95 FOODS  /  ' + title, 14, 14)
    doc.autoTable({ startY: 20, head: [headers], body: rows, styles: { fontSize: 8 }, headStyles: { fillColor: [14, 101, 83] } })
    doc.save(file)
  }
}
