// الاسم والمنصب بدل الإيميل، وتغيير الاسم والصورة من الإعدادات و«حسابي» (تحديث 115)
import { sb, session, rolesOf } from './db.js';
import { esc, formModal, toast } from './ui.js';
import { ROLE_SHORT } from './constants.js';
import { avatarHtml, iconPicker } from './imagepick.js';

export const nameOf = p => p.full_name || 'اكتبي اسمك';
/** عبارة الترحيب في الصفحة الرئيسية للطاقم، تكتبها الإدارة والاسم يضاف بعدها (تحديث 118). بدون تشكيل لأن بعض الخطوط لا تدعمه */
export const GREET = 'أهلا بك';
let greet = '';
export const setGreet = v => { greet = v || ''; };
export const greeting = (name, text = greet) => [text || GREET, name].filter(Boolean).join(' ');
// المنصب تحت الاسم معرّف (تحديث 119). في القوائم والصلاحيات يبقى ROLE_SHORT
const POSITION = { admin: 'المديرة', general_supervisor: 'المشرفة العامة', supervisor: 'المشرفة', teacher: 'المعلمة' };
/** المنصب فقط بدون وصف الصلاحيات، بالمؤنث دائمًا */
export const positionOf = p => rolesOf(p).map(r => POSITION[r] || ROLE_SHORT[r]).join(' + ');
/** تحديث الاسم والصورة في القائمة الجانبية بعد تغييرهما */
export const showMe = () => { const p = session.profile, a = document.querySelector('.user-chip [data-name]'); if (!a) return; a.textContent = nameOf(p); document.querySelector('#my-avatar').innerHTML = avatarHtml(p.avatar, p.full_name, 34); };

/** نافذة تغيير الاسم. الجوال والنبذة يبقيان كما هما */
export function editName(done) {
  const p = session.profile;
  formModal({ title: 'اسمي في الموقع', fields: `<div class="field"><label for="nm-in">الاسم</label><input id="nm-in" name="name" required maxlength="120" value="${esc(p.full_name || '')}"></div>`,
    onSubmit: async f => {
      const name = f.name.replace(/\s+/g, ' ').trim(); if (!name) { toast('اكتبي اسمك', 'warn'); return false; }
      const { error } = await sb.rpc('update_my_profile', { p_full_name: name, p_phone: p.phone || '', p_bio: p.bio || '' }); if (error) throw error;
      p.full_name = name; showMe(); toast('تم حفظ اسمك'); done();
    } });
}
/** نافذة تغيير الصورة أو الأيقونة */
export function editAvatar(done) {
  const p = session.profile;
  iconPicker({ title: 'صورة حسابي', current: p.avatar, name: p.full_name, onSave: async v => {
    const { error } = await sb.rpc('set_my_avatar', { p_avatar: v }); if (error) throw error;
    p.avatar = v; showMe(); toast('تم حفظ الصورة'); done();
  } });
}
