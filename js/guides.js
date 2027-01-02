// «الشروحات» (تحديث 100): عرض الفيديو والشرح المكتوب. تستعملها صفحة الطالبة والمعاينة في الإعدادات
import { esc } from './ui.js';
import { rich, plain } from './rich.js';
import { SUPABASE_URL } from './config.js';

if (!document.getElementById('gd-css')) document.head.insertAdjacentHTML('beforeend', `<style id="gd-css">
.gd-v{position:relative;width:100%;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:var(--rose-100)}.gd-v.tall{aspect-ratio:9/16;max-width:320px;margin-inline:auto}.gd-v iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.gd-f{display:block;width:100%;max-height:78vh;border-radius:14px;background:var(--rose-100)}
.gd-t{white-space:pre-line;overflow-wrap:anywhere;margin:.8rem 0 0}.gd-item h2{margin-bottom:.7rem}
</style>`);

/** رابط العرض داخل الصفحة لفيديو يوتيوب أو قوقل درايف، أو null لغيرهما */
export function embedOf(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|music)\./, ''), p = u.pathname.split('/').filter(Boolean);
  if (u.protocol !== 'https:') return null;
  if (h === 'youtu.be' || h === 'youtube.com' || h === 'youtube-nocookie.com') {
    const id = h === 'youtu.be' ? p[0] : p[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(p[0]) ? p[1] : null;
    return /^[\w-]{11}$/.test(id || '') ? { src: `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1`, tall: p[0] === 'shorts' } : null;
  }
  if (h === 'drive.google.com' && p[0] === 'file' && p[1] === 'd' && /^[\w-]{20,}$/.test(p[2] || '')) return { src: `https://drive.google.com/file/d/${p[2]}/preview`, tall: false };
  return null;
}
export const isLink = url => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };
export const fileUrl = path => `${SUPABASE_URL}/storage/v1/object/public/guides/${path}`;
/** المقطع لا يُحمَّل حتى تضغط الطالبة تشغيل: يوفر باقتها ومساحة الموقع */
export function guideHtml(x) {
  const v = !x.file && x.url && embedOf(x.url);
  return `${x.file ? `<video class="gd-f" controls playsinline preload="none" controlslist="nodownload" ${x.w && x.h ? `style="aspect-ratio:${+x.w}/${+x.h}"` : ''} ${/^data:image\/jpeg/.test(x.poster || '') ? `poster="${esc(x.poster)}"` : ''} src="${esc(fileUrl(x.file))}"></video>`
    : v ? `<div class="gd-v ${v.tall ? 'tall' : ''}"><iframe src="${esc(v.src)}" title="${esc(plain(x.title))}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
    : x.url && isLink(x.url) ? `<a class="btn secondary" href="${esc(x.url)}" target="_blank" rel="noopener">▶️ فتح الفيديو</a>` : ''}${x.text ? `<p class="gd-t">${rich(x.text)}</p>` : ''}`;
}
/** صفحة الطالبة: g من student_guides */
export function guidesPage(body, g) {
  body.innerHTML = `<div class="page-head"><div><h1>الشروحات</h1>${g.level ? `<div class="sub">${esc(g.level)}</div>` : ''}</div></div>
    ${g.items.length ? g.items.map(x => `<div class="card gd-item"><h2>${rich(x.title)}</h2>${guideHtml(x)}</div>`).join('')
      : `<div class="card" id="gd-none" style="text-align:center">${g.has_level ? 'شرح مستواك يجهز قريبًا.' : 'يظهر لك الشرح هنا بعد تحديد مستواك.'}</div>`}`;
}
