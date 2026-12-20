export const PARTICIPATION = {
  new: { label: 'جديدة', cls: 'info' },
  continuing: { label: 'مستمرة', cls: 'ok' },
  paused: { label: 'متوقفة', cls: 'warn' },
  returned: { label: 'عائدة بعد التوقف', cls: '' },
  withdrawn: { label: 'منسحبة', cls: 'err' },
};
export const GENERAL_STATUS = {
  active: { label: 'نشطة', cls: 'ok' },
  paused: { label: 'متوقفة', cls: 'warn' },
  withdrawn: { label: 'منسحبة', cls: 'err' },
  archived: { label: 'مؤرشفة', cls: 'grey' },
};
export const COURSE_STATUS = {
  upcoming: { label: 'قادمة', cls: 'info' },
  running: { label: 'جارية', cls: 'ok' },
  finished: { label: 'منتهية', cls: 'grey' },
};
export const ACTION_TYPES = {
  enroll: 'التحاق', continue: 'استمرار', pause: 'توقف', return: 'عودة بعد التوقف',
  withdraw: 'انسحاب', level_change: 'انتقال مستوى', other: 'إجراء آخر',
};
export const VALUE_TYPES = { check: 'علامة اختيار (تفعيل/إلغاء)', status: 'حالة (قائمة خيارات)', text: 'معلومة نصية' };
export const REQ_KINDS = { meeting: 'لقاء تلاوة', card: 'بطاقة إنجاز', other: 'استحقاق آخر' };
export const TEST_RESULTS = {
  not_tested: { label: 'لم تختبر', cls: 'grey' },
  passed: { label: 'اجتازت', cls: 'ok' },
  failed: { label: 'لم تجتز', cls: 'err' },
};
export const ROLES = { admin: 'مديرة', general_supervisor: 'مشرفة عامة (كل الصلاحيات)', editor: 'مُدخلة بيانات', viewer: 'اطلاع فقط', supervisor: 'مشرفة (مجموعاتها + اطلاع على المعلمات)', teacher: 'معلمة (صفحتها وتقييم طالباتها فقط)' };
export const JUZ_NAMES = ['الم', 'سيقول', 'تلك الرسل', 'لن تنالوا', 'والمحصنات', 'لا يحب الله', 'وإذا سمعوا', 'ولو أننا',
  'قال الملأ', 'واعلموا', 'يعتذرون', 'وما من دابة', 'وما أبرئ', 'ربما', 'سبحان الذي', 'قال ألم', 'اقترب للناس',
  'قد أفلح', 'وقال الذين', 'أمن خلق', 'اتل ما أوحي', 'ومن يقنت', 'وما لي', 'فمن أظلم', 'إليه يرد', 'حم',
  'قال فما خطبكم', 'قد سمع الله', 'تبارك', 'عم'];
export const ORDINALS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر',
  'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر',
  'التاسع عشر', 'العشرون', 'الحادي والعشرون', 'الثاني والعشرون', 'الثالث والعشرون', 'الرابع والعشرون',
  'الخامس والعشرون', 'السادس والعشرون', 'السابع والعشرون', 'الثامن والعشرون', 'التاسع والعشرون', 'الثلاثون'];
export const ORDINALS_F = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة',
  'الحادية عشرة', 'الثانية عشرة', 'الثالثة عشرة', 'الرابعة عشرة', 'الخامسة عشرة', 'السادسة عشرة', 'السابعة عشرة', 'الثامنة عشرة', 'التاسعة عشرة', 'العشرون'];
export const juzLabel = n => `الجزء ${ORDINALS[n - 1] || n} (${JUZ_NAMES[n - 1] || ''})`;
export const TAG_COLORS = ['#b5577a', '#9a4f69', '#d4889f', '#c9944a', '#7a6fb0', '#5f8f74', '#4f86a8', '#8f7c84', '#c0605e', '#a36fa0'];
