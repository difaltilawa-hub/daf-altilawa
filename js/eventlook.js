// خط ولون عنوان الفعالية ونص الطالبات (تحديث 113): عرض ما حُفظ قبل تحديث 121 في صفحة الطالبات
import { rpc } from './db.js';
import { esc } from './ui.js';
import { useFont, fontStack } from './theme.js';

const HEX = /^#[0-9a-f]{6}$/;
// بدون اختيار: العنوان كما كان بخط عناوين الموقع، ونص الطالبات بخط الموقع الأصلي الواضح
const cssOf = (k, { font, color } = {}) => { useFont(font); return [font || k === 'about' ? `font-family:${fontStack(font)}` : '', HEX.test(color || '') ? `color:${color}` : ''].filter(Boolean).join(';'); };
/** يوضع داخل الوسم. k: title أو about */
export const lookAttr = (look, k) => { const c = cssOf(k, look?.[k] || {}); return c ? ` style="${esc(c)}"` : ''; };

/** من تحديث 121 الخط واللون يُحفظان داخل النص نفسه (js/rich.js)، فيُفرَّغ الاختيار القديم بعد الحفظ */
export const dropLook = async (id, old) => { if (['title', 'about'].some(k => old?.[k]?.font || old?.[k]?.color)) await rpc('event_look', { p_id: id, p_look: {} }); };

if (!document.getElementById('el-css')) document.head.insertAdjacentHTML('beforeend', `<style id="el-css">
.el{margin-top:.5rem;padding:.6rem .7rem;border-radius:12px;background:var(--rose-50)}.el-k{font-size:.8rem;font-weight:600;color:var(--rose-800);margin:.1rem 0 .3rem}.el-fonts+.el-k{margin-top:.6rem}
.el-fonts,.el-cols{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}.el button{min-height:40px;border:1.5px solid var(--rose-200);border-radius:10px;background:#fff;color:var(--text);padding:.2rem .8rem;font:inherit;cursor:pointer}.el-fonts button{font-size:1.05rem;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.el button[aria-pressed=true]{border-color:var(--rose-600);box-shadow:0 0 0 2px var(--rose-600)}.el button:focus-visible{outline:3px solid var(--rose-400);outline-offset:2px}.el-cols button:not([data-c=""]){width:40px;padding:0;border-color:#fff}
.el-cols button:not([data-c=""])[aria-pressed=true]{box-shadow:0 0 0 2.5px var(--rose-800)}.el-own{display:inline-flex;align-items:center;gap:.4rem;margin:0;min-height:40px;padding:0 .5rem;border-radius:10px}.el-own.on{box-shadow:0 0 0 2px var(--rose-600)}.el-own input{width:40px;height:34px;padding:2px}
.ev-head .ev-about{font-size:1.08rem;line-height:1.95}
</style>`);
