// 
// UTILS
// 
// encodeURIComponent leaves ' ( ) * ! alone, and ' ends the string in onclick="fn('...')".
function encArg(value){return encodeURIComponent(value??'').replace(/['()*!]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}
// For any stored text placed into page markup or an input's value="...".
function escHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])}
function fr(n){return 'Rp '+(n||0).toLocaleString('id-ID')}

function ico(name){
  var icons={
    edit:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>',
    dup:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    del:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>',
    dis:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>',
    ena:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    plus:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    exp:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    close:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
  };
  return icons[name]||'';
}
function toast(msg,type='ok'){
 const t=document.createElement('div');
 t.className='toast';
 const icons={ok:'',err:'',info:'ℹ'};
 t.textContent=(icons[type]||'')+' '+msg;
 document.getElementById('toast-container').appendChild(t);
 setTimeout(()=>t.remove(),3000);
}
function confirm_act(msg,cb){if(window.confirm(msg))cb();}

const ANALYTICS_FILTERS = ['Hari Ini', '7 Hari', '30 Hari', 'Semua Waktu', 'Custom'];
function localDate(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
function analyticsCustomRange() {
  if (!window.analyticsCustomDateRange) {
    const today = localDate(new Date());
    window.analyticsCustomDateRange = { dateFrom: today, dateTo: today };
  }
  return window.analyticsCustomDateRange;
}
function setAnalyticsCustomRange(handler) {
  const from = document.querySelector(`[data-custom-from="${handler}"]`)?.value;
  const to = document.querySelector(`[data-custom-to="${handler}"]`)?.value;
  window.analyticsCustomDateRange = { dateFrom: from || to || localDate(new Date()), dateTo: to || from || localDate(new Date()) };
}
function toggleAnalyticsCustomFields(btn, filter) {
  const wrap = btn?.parentElement?.querySelector('[data-custom-fields]');
  if (wrap) wrap.style.display = filter === 'Custom' ? 'flex' : 'none';
}
function getDateRange(filter) {
  const now = new Date();
  const to = localDate(now);
  const days = filter === '7 Hari' ? 6 : filter === '30 Hari' ? 29 : 0;
  if (filter === 'Semua Waktu') return { range: 'all' };
  if (filter === 'Custom') {
    const custom = analyticsCustomRange();
    return { dateFrom: custom.dateFrom, dateTo: custom.dateTo, range: 'custom' };
  }
  const from = new Date(now);
  from.setDate(now.getDate() - days);
  return { dateFrom: localDate(from), dateTo: to, range: days ? `${days + 1}d` : 'today' };
}
function analyticsFilterButtons(current, handler) {
  const custom = analyticsCustomRange();
  const buttons = ANALYTICS_FILTERS.map(f =>
    `<button ${f === 'Custom' ? `data-analytics-filter-custom="${handler}"` : ''} style="padding:6px 14px;font-size:12px;font-weight:600;border:none;background:${f === current ? 'var(--or)' : 'transparent'};color:${f === current ? '#fff' : 'var(--txt3)'};cursor:pointer;font-family:var(--fn)" onclick="toggleAnalyticsCustomFields(this,'${f}');${handler}('${f}', this)">${f}</button>`
  ).join('');
  const customFields = `<span data-custom-fields style="${current === 'Custom' ? 'display:flex' : 'display:none'};align-items:center;gap:6px;padding:4px 8px;border-left:1px solid var(--brd2)">
    <input type="date" data-custom-from="${handler}" value="${custom.dateFrom}" style="width:126px;background:transparent;border:1px solid var(--brd2);border-radius:6px;color:var(--txt);font-size:12px;padding:4px 6px;font-family:var(--fn)" onchange="setAnalyticsCustomRange('${handler}');${handler}('Custom', document.querySelector('[data-analytics-filter-custom=&quot;${handler}&quot;]'))">
    <input type="date" data-custom-to="${handler}" value="${custom.dateTo}" style="width:126px;background:transparent;border:1px solid var(--brd2);border-radius:6px;color:var(--txt);font-size:12px;padding:4px 6px;font-family:var(--fn)" onchange="setAnalyticsCustomRange('${handler}');${handler}('Custom', document.querySelector('[data-analytics-filter-custom=&quot;${handler}&quot;]'))">
  </span>`;
  return buttons + customFields;
}

function toggleDarkMode() {
  const isDark = document.documentElement.classList.toggle('dark-mode');
  localStorage.setItem('nashty_dark_mode', isDark);
}
