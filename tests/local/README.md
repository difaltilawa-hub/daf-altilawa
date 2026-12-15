# بيئة الاختبار المحلية (للمطورين فقط)

لا تُستخدم في التشغيل الفعلي. تحاكي Supabase محليًا لاختبار النظام آليًا:
- `stub_auth.sql`: محاكاة مخطط auth وأدوار Supabase.
- `pgrst.conf`: إعداد PostgREST (سر JWT هنا قيمة اختبار محلية فقط).
- `server.mjs`: يخدم الملفات + محاكاة Supabase Auth + تمرير الطلبات إلى PostgREST.
- `e2e.mjs`: سيناريوهات الاختبار في متصفح آلي (Playwright).

المتطلبات: PostgreSQL على المنفذ 54329، و`postgrest` 12، وNode 20+ مع الحزم `pg` و`jsonwebtoken` و`playwright`.
التشغيل: `./reset.sh` ثم `node e2e.mjs`.
