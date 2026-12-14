# محتوای سئو (schoolium.ir)

هر صفحه یک فایل `.md` در همین پوشه است. نشانی صفحه از `slug` می‌آید:

- `slug: /school-website` ← صفحهٔ هدف در `/school-website`
- `slug: /blog/school-website-cost` ← مقاله در `/blog/school-website-cost`

```
---
slug: /school-website
title: "عنوان تگ title"
description: "توضیح متا"
draft: true   # اختیاری؛ منتشر نمی‌شود
---

# عنوان H1 (دقیقاً یکی)
```

بدنه: `##`/`###`، پاراگراف، فهرست با `-`، جدول، لینک `[متن](/slug)` یا `https://…` و `**پررنگ**`.
تصویر (خط جدا، webp در `public/`): `![متن alt](/images/…/file.webp){1280x900}`.
زیر `## پرسش‌های متداول` هر پرسش یک `###` و پاسخ زیر آن است؛ از آن‌ها FAQPage JSON-LD ساخته می‌شود.
لینک داخلی به صفحهٔ ناموجود، بیلد را رد می‌کند. تاریخ انتشار و lastmod از تاریخ کامیت git فایل می‌آید.

بعد از تغییر: `node apps/client/scripts/generate-content.mjs` (در `nx build client` خودکار اجرا می‌شود).
