# Schoolium Android App (Flutter + WebView + AdTrace)

پوستهٔ اندروید اسکولیوم (`ir.schoolium.app`) بر پایهٔ Flutter و WebView روی `https://schoolium.ir` با سه flavor (`direct`، `bazaar`، `myket`) و ادغام AdTrace Android SDK (`3.0.1`).

## ویژگی‌ها

- **WebView فارسی/RTL**: بارگذاری `https://schoolium.ir` (و ساب‌دامنه‌های `*.schoolium.ir`) داخل اپ، و باز کردن لینک‌های بیرونی در مرورگر سیستم.
- **جلوگیری از دوباره‌شماری و تداخل آفلاین**: افزودن توکن `SchooliumApp/1.0.0` به `User-Agent` تا Service Worker و `web-adtrace` در `apps/client` غیرفعال شوند.
- **صفحهٔ خطا/آفلاین**: نمایش صفحهٔ فارسی «تلاش مجدد» هنگام قطع شبکه یا خطای HTTP `5xx` صفحهٔ اصلی.
- **AdTrace Android SDK**: مقداردهی یک‌باره در `SchooliumApplication.onCreate` با توکن `n7wkiisknd53` (`sandbox` در debug و `production` در release)، همراه با `installreferrer:2.2` و `play-services-ads-identifier:18.0.1` و پلاگین‌های referrer اختصاصی برای هر flavor (`android-sdk-plugin-cafebazaar:3.0.1` فقط در `bazaar` و `android-sdk-plugin-myket:3.0.1` فقط در `myket`).

## ساخت APK

```sh
cd native/schoolium
flutter pub get

# بیلد دیباگ هر flavor
flutter build apk --debug --flavor direct
flutter build apk --debug --flavor bazaar
flutter build apk --debug --flavor myket

# بیلد انتشار (امضا از طریق متغیرهای محیطی؛ بدون کلید در ریپو)
ANDROID_KEYSTORE_PATH=/path/to/release.jks \
ANDROID_KEYSTORE_PASSWORD=... \
ANDROID_KEY_ALIAS=... \
ANDROID_KEY_PASSWORD=... \
flutter build apk --release --flavor direct
```
