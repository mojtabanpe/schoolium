import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:schoolium_app/main.dart';
import 'package:webview_flutter/webview_flutter.dart';

void main() {
  test('buildSchooliumUserAgent appends SchooliumApp token once', () {
    expect(
      buildSchooliumUserAgent('Mozilla/5.0 Android'),
      'Mozilla/5.0 Android $kSchooliumUaToken',
    );
    expect(
      buildSchooliumUserAgent('Mozilla/5.0 $kSchooliumUaToken'),
      'Mozilla/5.0 $kSchooliumUaToken',
    );
    expect(buildSchooliumUserAgent(null), kSchooliumUaToken);
  });

  test('isAllowedWebViewHost allows only dashboard and room hosts', () {
    expect(
      isAllowedWebViewHost(Uri.parse('https://dashboard.schoolium.ir/')),
      isTrue,
    );
    expect(
      isAllowedWebViewHost(Uri.parse('https://dashboard.schoolium.ir/demo')),
      isTrue,
    );
    expect(
      isAllowedWebViewHost(Uri.parse('https://room.schoolium.ir/join/abc')),
      isTrue,
    );
    // HTTP (non-HTTPS), marketing site, www, demo site, and external domains must open externally.
    expect(
      isAllowedWebViewHost(Uri.parse('http://dashboard.schoolium.ir/')),
      isFalse,
    );
    expect(isAllowedWebViewHost(Uri.parse('https://schoolium.ir/')), isFalse);
    expect(
      isAllowedWebViewHost(Uri.parse('https://www.schoolium.ir/')),
      isFalse,
    );
    expect(
      isAllowedWebViewHost(Uri.parse('https://demo.schoolium.ir/')),
      isFalse,
    );
    expect(isAllowedWebViewHost(Uri.parse('https://example.com/')), isFalse);
    expect(
      isAllowedWebViewHost(Uri.parse('mailto:hi@schoolium.ir')),
      isFalse,
    );
  });

  test('isAllowedMediaPermissionRequest grants only HTTPS dashboard/room media',
      () {
    const camAndMic = {
      WebViewPermissionResourceType.camera,
      WebViewPermissionResourceType.microphone,
    };

    expect(
      isAllowedMediaPermissionRequest(
        origin: Uri.parse('https://room.schoolium.ir/r/class-1'),
        types: camAndMic,
      ),
      isTrue,
    );
    expect(
      isAllowedMediaPermissionRequest(
        origin: Uri.parse('https://dashboard.schoolium.ir/meetings'),
        types: {WebViewPermissionResourceType.microphone},
      ),
      isTrue,
    );
    // HTTP (non-HTTPS) must be denied.
    expect(
      isAllowedMediaPermissionRequest(
        origin: Uri.parse('http://room.schoolium.ir/r/class-1'),
        types: camAndMic,
      ),
      isFalse,
    );
    // Other hosts (including schoolium.ir) must be denied.
    expect(
      isAllowedMediaPermissionRequest(
        origin: Uri.parse('https://schoolium.ir/'),
        types: camAndMic,
      ),
      isFalse,
    );
    expect(
      isAllowedMediaPermissionRequest(
        origin: Uri.parse('https://evil.example.com/'),
        types: camAndMic,
      ),
      isFalse,
    );
    // Null origin or empty resource set must be denied.
    expect(
      isAllowedMediaPermissionRequest(origin: null, types: camAndMic),
      isFalse,
    );
    expect(
      isAllowedMediaPermissionRequest(
        origin: Uri.parse('https://room.schoolium.ir/'),
        types: const {},
      ),
      isFalse,
    );
  });

  test('isMainPageHttp5xx flags 5xx on main document and ignores API/4xx', () {
    final mainUri = Uri.parse('https://dashboard.schoolium.ir/');
    expect(
      isMainPageHttp5xx(
        statusCode: 502,
        failedUri: Uri.parse('https://dashboard.schoolium.ir/'),
        currentMainUri: mainUri,
      ),
      isTrue,
    );
    expect(
      isMainPageHttp5xx(
        statusCode: 500,
        failedUri: Uri.parse('https://dashboard.schoolium.ir/api/auth/me'),
        currentMainUri: mainUri,
      ),
      isFalse,
    );
    expect(
      isMainPageHttp5xx(
        statusCode: 404,
        failedUri: Uri.parse('https://dashboard.schoolium.ir/'),
        currentMainUri: mainUri,
      ),
      isFalse,
    );
  });

  testWidgets('OfflineErrorView renders RTL retry button and triggers callback',
      (tester) async {
    var retried = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: OfflineErrorView(
              title: 'اتصال به اینترنت برقرار نشد',
              detail: 'لطفاً دوباره تلاش کنید.',
              onRetry: () => retried = true,
            ),
          ),
        ),
      ),
    );

    expect(find.text('اتصال به اینترنت برقرار نشد'), findsOneWidget);
    expect(find.text('تلاش مجدد'), findsOneWidget);

    await tester.tap(find.text('تلاش مجدد'));
    await tester.pump();
    expect(retried, isTrue);
  });
}
