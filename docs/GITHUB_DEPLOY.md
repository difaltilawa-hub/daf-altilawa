# رفع المشروع على GitHub ونشره برابط إلكتروني

الموقع ملفات ثابتة (HTML/CSS/JS) ولا يحتاج خادمًا أو أداة بناء، لذلك **GitHub Pages** هو الخيار الأنسب والمجاني.

## 1) إنشاء المستودع
1. سجّلي الدخول إلى <https://github.com> واضغطي **New repository**.
2. الاسم مثلًا `daf-altilawa`. اختاري **Public** (النشر المجاني على GitHub Pages يتطلب مستودعًا عامًا في الخطة المجانية).
   - هذا آمن: الملفات لا تحتوي بيانات الطالبات ولا أي مفتاح سري؛ البيانات محفوظة في Supabase ومحمية بتسجيل الدخول وسياسات RLS.
3. لا تضيفي README أو .gitignore من GitHub (موجودان في المشروع).

## 2) رفع الملفات
### الطريقة الأسهل (من المتصفح)
1. في صفحة المستودع الجديد اضغطي **uploading an existing file**.
2. اسحبي **محتوى** مجلد المشروع (index.html وcss وjs وsupabase وdocs ... ) وليس المجلد نفسه، بحيث يكون `index.html` في جذر المستودع.
3. اضغطي **Commit changes**.

### أو باستخدام Git من جهازك
```bash
cd daf-altilawa
git init
git add .
git commit -m "دفء التلاوة: الإصدار الأول"
git branch -M main
git remote add origin https://github.com/USERNAME/daf-altilawa.git
git push -u origin main
```

## 3) تفعيل GitHub Pages
1. في المستودع: **Settings → Pages**.
2. في **Build and deployment** اختاري **Source: Deploy from a branch**، ثم **Branch: main** والمجلد **/ (root)**، واضغطي **Save**.
3. بعد دقيقة أو دقيقتين يظهر الرابط: `https://USERNAME.github.io/daf-altilawa/`.

## 4) بعد النشر
1. أضيفي الرابط في Supabase: **Authentication → URL Configuration → Site URL** و**Redirect URLs**.
2. افتحي الرابط وأنشئي حساب المديرة (أول حساب).
3. أي تعديل لاحق على الملفات (مثل `js/config.js`) يُنشر تلقائيًا بعد رفعه إلى الفرع `main`.

## بدائل للنشر
- **Netlify** أو **Cloudflare Pages** أو **Vercel**: اربطي المستودع، واتركي أمر البناء فارغًا، ومجلد النشر `/`. تعمل مع المستودعات الخاصة مجانًا.
