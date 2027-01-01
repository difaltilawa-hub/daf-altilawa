// تبويبات الصفحات المدمجة (تحديث 105): كل صفحة تبقى برابطها، ويظهر فوقها تبويب للصفحات التي معها في القسم نفسه.
import { isAdmin, canOpen } from './db.js';

const SECTIONS = [
  // الإدارة فقط: لغيرها تبقى هذه الصفحات في القائمة الجانبية كما كانت
  { nav: 'supervision', admin: true, pages: [['supervision', '🌸 المجموعات'], ['tours', '🔎 الجولات'], ['missing', '⏳ بيانات ناقصة'], ['attendance', '📋 الحضور والإنجاز']] },
  { nav: 'makeups', admin: true, pages: [['makeups', '🔁 التعويضات'], ['copies', '✍️ متابعة النسخ']] },
  // لمن تفتح الصفحتين معًا
  { nav: 'settings', pages: [['import-reports', '🌸 تقارير المشرفات'], ['import-teacher', '🌷 تقارير المعلمات']] },
];
const find = page => SECTIONS.find(s => s.pages.some(([p]) => p === page) && (isAdmin() || (!s.admin && s.pages.every(([p]) => canOpen(p)))));

/** صفحة القائمة الجانبية التي تضم هذه الصفحة عند الإدارة */
export const sectionNav = page => isAdmin() ? find(page)?.nav : undefined;
export const sectionTabs = page => { const s = find(page); return !s ? '' : `<nav class="tabs" aria-label="أقسام الصفحة">${s.pages.map(([p, t]) => `<a class="tab-link" href="#/${p}"${p === page ? ' aria-current="page" style="color:var(--rose-700);border-bottom-color:var(--rose-600)"' : ''}>${t}</a>`).join('')}</nav>`; };

if (!document.getElementById('sec-css')) document.head.insertAdjacentHTML('beforeend', `<style id="sec-css">
#sec-tabs{padding:1.2rem 2rem 0;max-width:1500px}#sec-tabs:empty{display:none}#sec-tabs .tabs{margin:0}@media(max-width:900px){#sec-tabs{padding:.7rem .9rem 0}#sec-tabs .tabs{flex-wrap:wrap}#sec-tabs .tab-link{flex:1 0 auto;justify-content:center;padding:.55rem .5rem}}@media print{#sec-tabs{display:none}}</style>`);
