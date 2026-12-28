// اسم الطالبة صافيًا: بدون إيموجي ولا نقاط ولا زخارف (تحديث 085)
const HIDDEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const OTHER = /[\ufdf0-\ufdff]|[^\p{L}\p{Nd}\u064b-\u065f\u0670 ()'’\-\/]/gu; // كل ما ليس حرفًا أو رقمًا أو تشكيلًا أو قوسًا أو شرطة داخل الاسم

export function cleanStudentName(name) {
  return String(name ?? '')
    .replace(/[0-9#*]\ufe0f?\u20e3/g, ' ') // أرقام الإيموجي 8️⃣
    .replace(HIDDEN, '').replace(/ـ/g, '').replace(OTHER, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/^[\s\-\/'’)]+|[\s\-\/'’(]+$/g, '')
    .replace(/\s+/g, ' ').trim();
}
/** للحفظ: الاسم الصافي، ويبقى كما كُتب إذا لم يبقَ منه اسم */
export const nameToSave = name => { const c = cleanStudentName(name); return c.length >= 2 ? c : String(name ?? '').trim().replace(/\s+/g, ' '); };
