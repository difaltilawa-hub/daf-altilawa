// صفحة «الرسائل» (أيقونة ✉️ في القائمة): كل الرسائل السابقة + إرسال رسالة جديدة
import { mountMessages } from '../messages.js';
export async function render(el) {
  el.innerHTML = `<div class="page-head"><div><h1>✉️ الرسائل</h1><div class="sub">كل الرسائل الواردة والمرسلة. الجديدة عليها 🔴</div></div></div><div id="msgs"></div>`;
  await mountMessages(el.querySelector('#msgs'), { title: 'الرسائل' });
}
