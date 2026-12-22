// صفحة «حسابي»: الصورة، الاسم، الجوال، النبذة، الإيميل، كلمة المرور — لكل مستخدمة
import { sb, session, rolesOf } from '../db.js';
import { esc, toast, toastError } from '../ui.js';
import { ROLE_SHORT } from '../constants.js';
import { avatarHtml, iconPicker } from '../imagepick.js';

const authErr = e => {
  const m = e?.message || String(e);
  if (/same.*password|different from the old/i.test(m)) return 'كلمة المرور الجديدة يجب أن تختلف عن الحالية';
  if (/password.*(at least|short|weak)/i.test(m)) return 'كلمة المرور قصيرة أو ضعيفة (6 أحرف على الأقل)';
  if (/already.*(registered|exists)/i.test(m)) return 'هذا الإيميل مستخدم في حساب آخر';
  if (/invalid.*email|email.*invalid/i.test(m)) return 'الإيميل غير صحيح';
  if (/rate limit|too many/i.test(m)) return 'محاولات كثيرة، انتظري قليلًا ثم أعيدي المحاولة';
  if (/reauthenticat/i.test(m)) return 'يلزم تسجيل الدخول من جديد ثم إعادة المحاولة';
  return m;
};

export async function render(el) {
  const p = session.profile, u = session.user;
  el.innerHTML = `
    <div class="page-head"><div><h1>⚙️ حسابي</h1><div class="sub">بياناتك الشخصية وإعدادات الدخول — ${esc(rolesOf(p).map(r => ROLE_SHORT[r]).join(' + '))}</div></div></div>
    <div class="grid-2 acc-grid">
      <div class="card">
        <div class="card-head"><h3>بياناتي</h3></div>
        <div class="acc-avatar"><button type="button" class="av-btn" id="acc-av" title="تغيير الصورة">${avatarHtml(p.avatar, p.full_name || p.email, 84)}</button>
          <div><button type="button" class="btn sm secondary" id="acc-av2">🖼️ تغيير الصورة أو الأيقونة</button><div class="muted" style="font-size:.82rem;margin-top:.3rem">صورة أو إيموجي يظهر بجانب اسمك.</div></div></div>
        <form id="acc-form">
          <div class="field"><label>الاسم</label><input name="full_name" maxlength="120" value="${esc(p.full_name || '')}" placeholder="اسمك كما يظهر في الموقع"></div>
          <div class="field"><label>رقم الجوال</label><input name="phone" dir="ltr" inputmode="tel" maxlength="20" value="${esc(p.phone || '')}" placeholder="05xxxxxxxx"></div>
          <div class="field"><label>نبذة عني</label><textarea name="bio" maxlength="1000" rows="4" placeholder="نبذة قصيرة (اختياري)">${esc(p.bio || '')}</textarea></div>
          <button class="btn" type="submit" id="acc-save">حفظ البيانات</button>
        </form>
      </div>
      <div>
        <div class="card">
          <div class="card-head"><h3>✉️ الإيميل</h3></div>
          <div class="muted" style="margin-bottom:.5rem">الإيميل الحالي: <b dir="ltr">${esc(u?.email || p.email || '')}</b>${u?.new_email ? `<br>بانتظار التأكيد: <b dir="ltr">${esc(u.new_email)}</b>` : ''}</div>
          <form id="em-form">
            <div class="field"><label>الإيميل الجديد</label><input name="email" type="email" dir="ltr" required maxlength="200" placeholder="name@gmail.com"></div>
            <button class="btn secondary" type="submit">تغيير الإيميل</button>
            <div class="muted" style="font-size:.82rem;margin-top:.4rem">ستصلك رسالة تأكيد على الإيميل (وقد تصل أيضًا على الإيميل الحالي). اضغطي الرابط في الرسالة، وبعدها يتغيّر إيميل الدخول.</div>
          </form>
        </div>
        <div class="card">
          <div class="card-head"><h3>🔑 كلمة المرور</h3></div>
          <form id="pw-form">
            <div class="field"><label>كلمة المرور الجديدة</label><input name="pw1" type="password" dir="ltr" required minlength="6" autocomplete="new-password"></div>
            <div class="field"><label>تأكيد كلمة المرور</label><input name="pw2" type="password" dir="ltr" required minlength="6" autocomplete="new-password"></div>
            <button class="btn secondary" type="submit">تغيير كلمة المرور</button>
          </form>
        </div>
      </div>
    </div>`;

  const setAv = () => iconPicker({ title: 'صورة حسابي', current: p.avatar, name: p.full_name || p.email, onSave: async v => {
    const { error } = await sb.rpc('set_my_avatar', { p_avatar: v }); if (error) throw error;
    p.avatar = v; el.querySelector('#acc-av').innerHTML = avatarHtml(v, p.full_name || p.email, 84);
    const side = document.querySelector('#my-avatar'); if (side) side.innerHTML = avatarHtml(v, p.full_name || p.email, 34);
    toast('تم حفظ الصورة');
  } });
  el.querySelector('#acc-av').onclick = setAv; el.querySelector('#acc-av2').onclick = setAv;

  el.querySelector('#acc-form').addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(e.target); const b = el.querySelector('#acc-save'); b.disabled = true;
    try {
      const v = { p_full_name: f.get('full_name').trim(), p_phone: f.get('phone').trim(), p_bio: f.get('bio').trim() };
      const { error } = await sb.rpc('update_my_profile', v); if (error) throw error;
      Object.assign(p, { full_name: v.p_full_name || null, phone: v.p_phone || null, bio: v.p_bio || null });
      const nm = document.querySelector('.user-chip [data-name]'); if (nm) nm.textContent = p.full_name || p.email;
      toast('تم حفظ بياناتك');
    } catch (err) { toastError(err); }
    b.disabled = false;
  });

  el.querySelector('#em-form').addEventListener('submit', async e => {
    e.preventDefault(); const email = new FormData(e.target).get('email').trim().toLowerCase();
    if (email === (u?.email || '').toLowerCase()) return toast('هذا هو إيميلك الحالي', 'warn');
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const { data, error } = await sb.auth.updateUser({ email }, { emailRedirectTo: location.origin + location.pathname });
      if (error) throw new Error(authErr(error));
      if (data?.user?.email?.toLowerCase() === email) { session.user = data.user; p.email = email; toast('تم تغيير الإيميل'); render(el); }
      else toast('أرسلنا رابط التأكيد إلى ' + email + '. افتحي الرسالة واضغطي الرابط لإكمال التغيير.', 'success', 8000);
      e.target.reset();
    } catch (err) { toastError(err); }
    btn.disabled = false;
  });

  el.querySelector('#pw-form').addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(e.target);
    if (f.get('pw1') !== f.get('pw2')) return toast('كلمتا المرور غير متطابقتين', 'warn');
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const { error } = await sb.auth.updateUser({ password: f.get('pw1') });
      if (error) throw new Error(authErr(error));
      toast('تم تغيير كلمة المرور ✅'); e.target.reset();
    } catch (err) { toastError(err); }
    btn.disabled = false;
  });
}
