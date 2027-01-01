// 
// NAVIGATION
// 
const PAGE_TITLES={
 dashboard:'Dashboard',categories:'Kategori Menu',products:'Produk',
 modifiers:'Modifier Groups','pos-general':'POS — Pengaturan Umum',
 'pos-payment':'POS — Metode Pembayaran','pos-receipt':'POS — Pengaturan Struk Kasir','pos-kitchen-receipt':'POS — Pengaturan Struk Kitchen',
 'kds-time':'KDS — Production Time',
 'kds-alerts':'KDS — KDS Settings','kds-analytics':'KDS — Analytics',
 owners:'Owners',managers:'Managers',cashiers:'Kasir',
 outlets:'Outlets',reports:'Laporan','transaction-history':'Riwayat Transaksi','customer-analytics':'Analitik Pelanggan','menu-engineering':'Menu Engineering Analytics',settings:'Pengaturan',actlogs:'Activity Logs'
};

const PAGES={};
PAGE_TITLES['pos-void-pin'] = 'POS - PIN Void';
let curPage='dashboard';

function readActiveOutlet() {
 try {
   return JSON.parse(localStorage.getItem('nashty_outlet') || 'null');
 } catch (_) {
   return null;
 }
}

function syncActiveOutletDisplay(outlets = []) {
 const storedOutlet = readActiveOutlet();
 const sessionOutletId = typeof API !== 'undefined' ? API.session?.outletId : null;
 const activeOutletId = sessionOutletId || storedOutlet?.id || storedOutlet?.outlet_id;
 const activeOutlet = outlets.find(outlet => String(outlet.id) === String(activeOutletId)) || storedOutlet;
 const activeOutletName = String(activeOutlet?.name || '').trim() || 'Outlet';

 document.querySelectorAll('[data-active-outlet-name]').forEach(element => {
   element.textContent = activeOutletName;
 });

 if (activeOutlet && storedOutlet && String(activeOutletId) === String(storedOutlet.id || storedOutlet.outlet_id)) {
   localStorage.setItem('nashty_outlet', JSON.stringify({ ...storedOutlet, name: activeOutletName }));
 }
}

window.syncActiveOutletDisplay = syncActiveOutletDisplay;
syncActiveOutletDisplay();

async function nav(page,el){
 curPage=page;
 window.currentPage=page; // For auto-refresh modules
 document.querySelectorAll('.sb-item').forEach(i=>i.classList.remove('act'));
 if(el)el.classList.add('act');
 document.getElementById('page-title').textContent=PAGE_TITLES[page]||page;
 document.getElementById('trail-cur').textContent=PAGE_TITLES[page]||page;
 document.getElementById('page-area').innerHTML='<div style=\"padding:40px;text-align:center;color:var(--txt3)\">Memuat data...</div>';
 
 if(PAGES[page]){
   try {
     document.getElementById('page-area').innerHTML = await PAGES[page]();
   } catch(e) {
     document.getElementById('page-area').innerHTML = '<div style=\"padding:40px;color:red\">Error: ' + e.message + '</div>';
   }
 } else {
   document.getElementById('page-area').innerHTML = '<p>Coming soon</p>';
 }
 window.scrollTo&&window.scrollTo(0,0);
}
