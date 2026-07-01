import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { NASHTY_LOGO_B64 } from '@/lib/logoBase64'
import type { Menu, Recipe } from '@/types'

// ── Shared palette (light theme, matches existing PDF exports) ──
export const PDF = {
  BG:       [255,255,255] as [number,number,number],
  HEADER_BG:[12,12,12]   as [number,number,number],
  PRIMARY:  [228,84,12]  as [number,number,number],
  SURFACE:  [240,237,232]as [number,number,number],
  SURFACE2: [250,250,248]as [number,number,number],
  TEXT:     [24,18,10]   as [number,number,number],
  TEXT_LT:  [156,143,132]as [number,number,number],
  WHITE:    [255,255,255]as [number,number,number],
  FOOTER_BG:[240,237,232]as [number,number,number],
}

function addHeader(doc: jsPDF, subtitle: string) {
  const W = doc.internal.pageSize.width
  doc.setFillColor(...PDF.HEADER_BG); doc.rect(0,0,W,22,'F')
  try { doc.addImage(NASHTY_LOGO_B64,'PNG',3,1,20,20) } catch {}
  doc.setTextColor(...PDF.PRIMARY); doc.setFontSize(14); doc.setFont('helvetica','bold')
  doc.text('NASHTY COST SYSTEM',27,10)
  doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(...PDF.WHITE)
  doc.text(subtitle,27,16)
  doc.text(new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'}),W-14,16,{align:'right'})
}

function addFooter(doc: jsPDF) {
  const W  = doc.internal.pageSize.width
  const pH = doc.internal.pageSize.height
  doc.setFillColor(...PDF.FOOTER_BG); doc.rect(0,pH-12,W,12,'F')
  doc.setFontSize(7); doc.setTextColor(...PDF.TEXT_LT); doc.setFont('helvetica','normal')
  doc.text('Nashty Cost System — Internal Use Only',14,pH-5)
  doc.text(`Dicetak: ${new Date().toLocaleString('id-ID')}`,W-14,pH-5,{align:'right'})
}

function addSummaryBoxes(doc: jsPDF, startY: number, boxes: {label:string;val:string}[]) {
  let bx = 14
  const bw = 44
  boxes.forEach(b=>{
    doc.setFillColor(...PDF.SURFACE); doc.roundedRect(bx,startY,bw,16,2,2,'F')
    doc.setFontSize(7); doc.setTextColor(...PDF.TEXT_LT); doc.setFont('helvetica','normal')
    doc.text(b.label.toUpperCase(),bx+2,startY+6)
    doc.setFontSize(9); doc.setFont('helvetica','bold'); doc.setTextColor(...PDF.TEXT)
    doc.text(b.val,bx+2,startY+12)
    bx += bw+2
  })
}

// ── STANDARD RECIPE PDF ──────────────────────────────────────
export function exportStandardRecipePdf(item: Menu | Recipe, type: 'menu'|'recipe') {
  const doc = new jsPDF()
  const isMenu = type === 'menu'
  const m = item as Menu
  const r = item as Recipe

  addHeader(doc, 'Standard Recipe Card')

  // Title
  doc.setTextColor(...PDF.TEXT); doc.setFontSize(18); doc.setFont('helvetica','bold')
  doc.text(item.nama,14,34)
  doc.setFontSize(10); doc.setFont('helvetica','normal'); doc.setTextColor(...PDF.TEXT_LT)
  const yieldStr = isMenu
    ? `Harga Jual: Rp ${(m.hargaJual||0).toLocaleString('id-ID')}`
    : `Yield: ${r.yieldTotal} ${r.yieldSatuan}`
  doc.text(`${item.kategori}  |  ${yieldStr}`,14,41)

  // Summary boxes
  if (isMenu) {
    addSummaryBoxes(doc, 47, [
      { label:'Total HPP',   val:`Rp ${Math.round(m.totalHpp||0).toLocaleString('id-ID')}` },
      { label:'Harga Jual',  val:`Rp ${(m.hargaJual||0).toLocaleString('id-ID')}` },
      { label:'Food Cost',   val:`${(m.foodCostPct||0).toFixed(1)}%` },
      { label:'Margin',      val:`Rp ${Math.round(m.margin||0).toLocaleString('id-ID')}` },
    ])
  } else {
    addSummaryBoxes(doc, 47, [
      { label:'HPP Total',   val:`Rp ${Math.round(r.hppTotal||0).toLocaleString('id-ID')}` },
      { label:'HPP/'+r.yieldSatuan, val:`Rp ${Math.round(r.hppPerUnit||0).toLocaleString('id-ID')}` },
      { label:'Jumlah Item', val:`${(r.items||[]).length} item` },
      { label:'Yield',       val:`${r.yieldTotal} ${r.yieldSatuan}` },
    ])
  }

  // Items table
  const rows = (item.items||[]).map(it=>[
    it.nama,
    it.type==='bahan'?'Bahan':'Recipe',
    String(it.qty),
    it.satuan,
  ])

  const hppTotal = isMenu ? (m.totalHpp||0) : (r.hppTotal||0)

  autoTable(doc,{
    startY: 70,
    head: [['Nama Bahan / Item','Tipe','Qty','Satuan']],
    body: rows,
    headStyles:{ fillColor:PDF.PRIMARY, textColor:255, fontSize:8, fontStyle:'bold' },
    bodyStyles:{ fontSize:9, textColor:PDF.TEXT },
    alternateRowStyles:{ fillColor:PDF.SURFACE2 },
    columnStyles:{
      0:{ cellWidth:'auto' },
      1:{ cellWidth:24 },
      2:{ halign:'right', cellWidth:18 },
      3:{ cellWidth:22 },
    },
    foot:[['','','','HPP Total: Rp '+Math.round(hppTotal).toLocaleString('id-ID')]],
    footStyles:{ fillColor:PDF.SURFACE, textColor:PDF.TEXT, fontStyle:'bold', halign:'right' },
  })

  // Catatan section
  const catatan = isMenu ? (m.catatan||'') : (r.catatan||'')
  if (catatan) {
    const finalY = (doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY || 200
    const y = finalY + 10
    doc.setFontSize(8); doc.setFont('helvetica','bold'); doc.setTextColor(...PDF.PRIMARY)
    doc.text('CATATAN', 14, y)
    doc.setFillColor(...PDF.SURFACE); doc.roundedRect(14, y+2, 182, 1, 0, 0, 'F')
    doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(...PDF.TEXT)
    const lines = doc.splitTextToSize(catatan, 178)
    let ly = y + 8
    lines.forEach((line: string) => { doc.text(line, 14, ly); ly += 5.5 })
  }

  addFooter(doc)
  doc.save(`standard-recipe-${item.nama.replace(/\s+/g,'-').toLowerCase()}.pdf`)
}
