// الإجازة الرسمية (تحديث 054): لقاء التلاوة وبطاقته إجازة لكل طالبات المجموعة.
// sup_groups.holidays: [{ w: الأسبوع, d: اللقاء }] — لا تُحسب حضورًا ولا غيابًا، ولا تظهر في التقارير، ولا تؤثر على التميز.
export const HOLIDAY = '🏖️';
export const isHoliday = (G, w, d) => Array.isArray(G?.holidays) && G.holidays.some(h => h.w === w && h.d === d);
