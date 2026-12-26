// منطق رموز المتابعة والتقرير الأسبوعي (تحديث 073): تستخدمه صفحة المشرفة وملف الطالبة، فيطلع التقرير نفسه في المكانين.
import { isHoliday } from './holidays.js';

export const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
export const toAr = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
export const ordName = n => ORD[n - 1] || 'رقم ' + toAr(n);
export const stripStars = t => String(t).replace(/[*_~>]/g, '').trim();
export const fill = (tpl, vars) => String(tpl ?? '').replace(/\{([^{}]+)\}/g, (m, k) => k in vars ? vars[k] : m);

/** X: { G المجموعة، syms رموزها مرتبة، markMap، symById، pendMap } — تُقرأ عند كل استعمال، فتبقى محدّثة */
export function markLogic(X) {
  // الرموز الموحدة من «إعدادات الإدارة» (الرموز القديمة غير الموحدة تبقى لعرض ما سُجّل بها فقط)
  const live = () => X.syms.some(s => s.master_id) ? X.syms.filter(s => s.master_id) : X.syms;
  const T = () => live().filter(s => s.kind === 'tilawa'), B = () => live().filter(s => s.kind === 'bataqa'), A = () => live().filter(s => s.kind === 'activity');
  const C = () => live().find(s => s.kind === 'challenge') || null; // رمز التحدي
  const chlWeeks = () => (X.G.challenge_weeks || []).filter(n => n >= 1 && n <= (X.G.total_weeks || 1));
  // التحدي مفعّل في هذا الأسبوع؟ (بدون تحديد أسابيع = كل الأسابيع)
  const chlOn = w => !!(X.G.challenge_enabled && C()) && (w == null || !chlWeeks().length || chlWeeks().includes(w));
  const spw = () => X.G.sessions_per_week || 1;
  // آخر لقاء في الدورة (آخر أسبوع، آخر يوم): تلاوة فقط بدون بطاقة
  const noCard = (w, d) => w === (X.G.total_weeks || 0) && d === spw();
  // إجازة رسمية: لا خانات لهذا اللقاء، فلا يدخل في التقارير ولا الغياب ولا التميز، وما سُجّل فيه قبلها محفوظ ومخفي (تحديث 054)
  const hol = (w, d) => isHoliday(X.G, w, d);
  const sessionKeys = (w = 0) => { const k = []; for (let d = 1; d <= spw(); d++) { if (hol(w, d)) continue; k.push({ kind: 'lqa', d }); if (!noCard(w, d)) k.push({ kind: 'btq', d }); } return k; };
  const val = (w, kind, d, sid) => { if (hol(w, d)) return null; const m = X.markMap.get(`${sid}|${w}|${d}|${kind}`); return m ? X.symById.get(m.symbol_id) || null : null; };
  const isAbs = s => s?.meaning === 'absence';
  const followup = (w, d, sid) => isAbs(val(w, 'lqa', d, sid)); // غياب التلاوة = غياب تابع في البطاقة
  // أول لقاء تحضره الطالبة مع المعلمة (أول لقاء تلاوة غير مسجّل كغياب) لا يكون له رمز
  const firstMeeting = sid => { for (let w = 1; w <= (X.G.total_weeks || 1); w++) for (let d = 1; d <= spw(); d++) if (!hol(w, d) && !isAbs(val(w, 'lqa', d, sid))) return { w, d }; return null; };
  // الخانة المتروكة من تقرير قديم لها رمز ينتظر التعبئة، فلا تُعامل كأول لقاء بلا رمز
  const isFirst = (w, d, sid) => { if (X.pendMap.has(`${sid}|${w}|${d}|lqa`)) return false; const f = firstMeeting(sid); return !!f && f.w === w && f.d === d; };
  const allTop = (w, sid) => sessionKeys(w).length > 0 && sessionKeys(w).every(s => {
    if (s.kind === 'lqa' && isFirst(w, s.d, sid) && !val(w, 'lqa', s.d, sid)) return true; // أول لقاء بلا رمز لا يُسقط التميز
    const top = (s.kind === 'lqa' ? T() : B()).find(x => x.is_basic !== false); if (!top) return false; // أعلى رمز = أول رمز أساسي
    if (s.kind === 'btq' && followup(w, s.d, sid)) return false;
    return val(w, s.kind, s.d, sid)?.id === top.id;
  });
  // إنجاز التحدي في الأسبوع (في يوم التحدي المحدد)
  const chlDone = (w, sid) => { for (let d = 1; d <= 7; d++) if (X.markMap.has(`${sid}|${w}|${d}|chl`)) return true; return false; };
  // التميز: أعلى رمز في كل اللقاءات، وفي أسابيع التحدي يلزم معه إنجاز التحدي (من لا تنجزه يسقط عنها التميز حتى لو أنجزت المطلوب)
  const isExcellent = (w, sid) => allTop(w, sid) && (!chlOn(w) || hol(w, X.G.challenge_day) || chlDone(w, sid));
  // متميزة في عدة أسابيع: كل أسبوع فيه لقاءات (أسبوع الإجازة الكامل لا يُحسب عليها)
  const excellentAll = (weeks, sid) => { const l = weeks.filter(w => sessionKeys(w).length); return l.length > 0 && l.every(w => isExcellent(w, sid)); };

  /** رموز طالبة في سطر التقرير، بترتيب اللقاءات. S: إعدادات التقرير */
  const slots = (weeks, sid, S) => {
    const out = [];
    for (const w of weeks) {
      for (const k of sessionKeys(w)) {
        if (k.kind === 'lqa' && isFirst(w, k.d, sid) && !val(w, 'lqa', k.d, sid)) { if (S.first_meeting) out.push(S.first_meeting); continue; } // أول لقاء بلا رمز
        if (k.kind === 'btq' && followup(w, k.d, sid)) { out.push(S.followup); continue; }
        const v = val(w, k.kind, k.d, sid); out.push(v && v.is_basic !== false ? v.emoji : S.empty_slot);
      }
      if (chlOn(w) && C().is_basic !== false && chlDone(w, sid)) out.push(C().emoji);
    }
    if (excellentAll(weeks, sid)) out.push(X.G.excellence_emoji);
    return out;
  };
  /** أسطر «رموز الدورة» */
  const legend = (weeks, S) => [...[...T(), ...B()].filter(s => s.is_basic !== false).map(s => `${s.emoji} : ${s.label}`), `${S.followup} : ${S.followup_label}`,
    ...(S.first_meeting ? [`${S.first_meeting} : أول لقاء مع المعلمة`] : []), ...(weeks.some(w => chlOn(w)) && C().is_basic !== false ? [`${C().emoji} : ${C().label}`] : []), `${X.G.excellence_emoji} : ${X.G.excellence_label}`];

  return { live, T, B, A, C, chlWeeks, chlOn, spw, noCard, hol, sessionKeys, val, isAbs, followup, isFirst, chlDone, excellentAll, slots, legend };
}
