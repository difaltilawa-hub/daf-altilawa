// قراءة تقرير المعلمة القديم: أسماء وبجانبها رموز بأي ترتيب، قبل الاسم أو بعده (تحديث 090)
import { normalizeName, plainName, matchEntries } from './normalize.js';
import { ORDINALS_F } from './constants.js';

const SYM = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{So}]/u;
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ar', { granularity: 'grapheme' }) : null;
const graphemes = s => seg ? [...seg.segment(s)].map(x => x.segment) : [...s];
/** الرمز بدون لون البشرة وعلامات الشكل، فيُعرف 🎙 و🎙️ كرمز واحد */
export const symKey = t => t.replace(/[\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, '');
const KEYCAP = /[0-9#*]\uFE0F?\u20E3/gu;
const NUMBER = /^[\s.\-–_•*]*[\d٠-٩]+\s*[.)\-–ـ:،\/]*\s*/;
const HEAD = /^(ال)?(مستوي|فتره|لقاء|تقرير|دوره|اسبوع|يوم|تاريخ|معلمه|استاذه|طالبات|اسماء الطالبات)( |$)/;
const PERIOD = /(?:^|\s)الفتره\s+(\S.*)$/;

/** اسم الفترة المكتوب في سطر العنوان، أو '' */
export function periodTitle(line) {
  if (NUMBER.test(line.replace(KEYCAP, ' '))) return '';
  return normalizeName(plainName(line.replace(KEYCAP, ' '))).match(PERIOD)?.[1].trim() || '';
}

/** { rows: [{ name, tokens }], unread: [سطر] } */
export function parseTeacherReport(text) {
  const rows = [], unread = [];
  for (const raw of String(text || '').replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').split(/\r?\n/)) {
    const caps = /^\s*(?:[0-9]\uFE0F?\u20E3\s*)+/u.test(raw), line = raw.replace(KEYCAP, ' ').trim();
    if (!line) continue;
    const tokens = [], rest = [];
    for (const g of graphemes(line)) SYM.test(g) ? tokens.push(symKey(g)) : rest.push(g);
    const body = rest.join(''), numbered = caps || NUMBER.test(body);
    const name = plainName(body.replace(NUMBER, '')).replace(/[ـ*_~]/g, '').replace(/^[\s:.\-–—،,()]+|[\s:.\-–—،,()]+$/g, '').replace(/\s+/g, ' ');
    if (normalizeName(name).replace(/[\d ]/g, '').length < 2) { // رموز في سطر وحدها: تتبع الاسم الذي فوقها
      if (tokens.length && rows.length && !rows.at(-1).tokens.length) rows.at(-1).tokens = tokens;
      continue;
    }
    if (!numbered && HEAD.test(normalizeName(name))) continue;
    if (!numbered && !tokens.length && normalizeName(name).split(' ').length > 6) { unread.push(raw.trim()); continue; }
    rows.push({ name, tokens, numbered });
  }
  return { rows, unread };
}

/** نص فيه تقارير عدة فترات: يوزّعه حسب عناوين «الفترة …». الناتج Map: رقم الفترة ← نصها، أو null إذا كان لفترة واحدة أو لم تُعرف الفترات */
export function splitPeriods(text, periods) {
  const parts = []; let cur = null; const before = [];
  for (const l of String(text || '').split('\n')) { const t = periodTitle(l); if (t) parts.push(cur = { t, lines: [l] }); else (cur ? cur.lines : before).push(l); }
  if (parts.length < 2) return null;
  const strip = s => normalizeName(plainName(s)).replace(/^الفتره /, ''), out = new Map();
  for (const p of parts) {
    const n = ORDINALS_F.findIndex(o => { const k = normalizeName(o); return p.t === k || p.t.startsWith(k + ' '); }), d = p.t.match(/^\d+/), i = n >= 0 ? n : d ? +d[0] - 1 : -1;
    const hit = periods.find(x => strip(x.name) === p.t) || periods.find(x => p.t.startsWith(strip(x.name) + ' ')) || periods[i];
    if (!hit || out.has(hit.id)) return null;
    out.set(hit.id, p.lines.join('\n').trim());
  }
  return out;
}

/** خيار القائمة الثانية المقترح لكل رمز: علامات النسخ ← «تسجيل ونسخ»، والمايك ← «تسجيل فقط»، وغيرها تُتجاهل */
const WRITE = new Set(['📝', '✍', '🖊', '🖋', '✏', '🖍', '📄', '📃', '🗒']), MIC = new Set(['🎤', '🎙', '🎧', '🔊']);
export const isCopy = o => /نسخ/.test(o?.label || '');
export function guessMeaning(sym, opts) {
  if (WRITE.has(sym)) return (opts.find(o => isCopy(o) && /تسجيل/.test(o.label)) || opts.find(isCopy))?.id ?? null;
  if (MIC.has(sym)) return opts.find(o => /تسجيل/.test(o.label) && !isCopy(o))?.id ?? null;
  return ''; // '' = يُتجاهل، null = يحتاج اختيارها
}
/** خيار الطالبة من رموزها: { opt } أو { clash } إذا اختلفت المعاني. خيار النسخ يغلب، لأن من عليها نسخ عليها تسجيل */
export function resolveTokens(tokens, meaning, opts) {
  const ids = [...new Set(tokens.map(t => meaning.get(t)).filter(Boolean))], copy = ids.filter(i => isCopy(opts.find(o => o.id === i)));
  return ids.length < 2 ? { opt: ids[0] || '' } : copy.length === 1 ? { opt: copy[0] } : { opt: '', clash: true };
}

/** طالبة لكل سطر: طالبات الفترة أولًا، ثم باقي طالبات الدورة. { sid, kind: match|review|new|dup } */
export function matchRows(rows, inPeriod, all, aliases = []) {
  const e = rows.map(r => ({ name: r.name })), a = matchEntries(e, inPeriod, aliases), b = matchEntries(e, all, aliases);
  const sure = rows.map((_, i) => a[i].kind === 'match' ? a[i].student.id : b[i].kind === 'match' ? b[i].student.id : ''), taken = new Set(sure.filter(Boolean));
  return rows.map((_, i) => {
    if (a[i].kind === 'dup') return { sid: '', kind: 'dup' };
    if (sure[i]) return { sid: sure[i], kind: 'match' };
    const c = [...a[i].candidates, ...b[i].candidates].find(x => !taken.has(x.student.id));
    if (!c) return { sid: '', kind: 'new' };
    taken.add(c.student.id); return { sid: c.student.id, kind: 'review' };
  });
}
