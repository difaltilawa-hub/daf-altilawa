// إعدادات التقرير الأسبوعي لمجموعات المشرفات — واحدة لكل المجموعات
// تُحفظ في app_settings بالمفتاح sup_report_settings وتُعدَّل من صفحة «إعدادات التقرير الأسبوعي»
export const RS_KEY = 'sup_report_settings';
export const RS_DEFAULT = {
  title: '*تقرير الأسبوع {الأسبوع}✨:*', row: '{الرقم}. {الاسم} : {الرموز}',
  empty_slot: '—', followup: '▫️', first_meeting: '', ar_digits: false,
  exc_title: '*{اسم التميز} {رمز التميز}✨:*\n> للأسبوع {الأسبوع} {رمز التميز}', exc_empty: 'لا توجد طالبات متميزات هذا الأسبوع',
  legend_title: '*رموز الدورة:*', followup_label: 'غياب تابع', act_empty: 'لا توجد طالبات',
  extra: [], // تقارير إضافية: [{ id, title, activity (اسم الفعالية), empty }]
};
export const rsMerge = v => Object.assign({}, RS_DEFAULT, v && typeof v === 'object' ? v : {}, { extra: Array.isArray(v?.extra) ? v.extra : [] });
// مطابقة الفعالية بالاسم (بدون مسافات زائدة)، أو بالرمز إن لم يوجد الاسم
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();
export const sameActivity = (sym, key) => !!key && (norm(sym.label) === norm(key) || norm(sym.emoji) === norm(key));
