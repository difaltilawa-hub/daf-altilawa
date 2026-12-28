// بداية إعدادات صفحة التدريب (تحديث 086). تعدّل عليها الإدارة من «الإعدادات» ← «تجربة المعلمات»
export const KINDS = {
  jali: { name: 'اللحن الجلي', items: ['تغيير حركة', 'حذف حركة', 'حذف حرف', 'زيادة حرف', 'إبدال حرف'] },
  khafi: { name: 'الملاحظات التجويدية', items: ['غنة', 'مد', 'تفخيم أو ترقيق', 'مخرج', 'قلقلة'] },
};
export const PERIODS = ['أستاذة سعدية', 'أستاذة هاجر'];
/** المحفوظ من الإعدادات، وما نقص منه يبقى على البداية */
export const kindsOf = saved => Object.fromEntries(Object.entries(KINDS).map(([k, d]) => [k, saved?.[k]?.items?.length ? { name: saved[k].name || d.name, items: [...saved[k].items] } : { name: d.name, items: [...d.items] }]));
export const periodsOf = saved => PERIODS.map((d, i) => saved?.[i] || d);
