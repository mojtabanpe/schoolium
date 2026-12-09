import 'package:flutter_test/flutter_test.dart';
import 'package:schoolium_app/main.dart';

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

  test('isSchooliumHost allows apex and subdomains only', () {
    expect(isSchooliumHost(Uri.parse('https://schoolium.ir/')), isTrue);
    expect(isSchooliumHost(Uri.parse('https://demo.schoolium.ir/')), isTrue);
    expect(isSchooliumHost(Uri.parse('https://dashboard.schoolium.ir/demo')), isTrue);
    expect(isSchooliumHost(Uri.parse('https://example.com/')), isFalse);
    expect(isSchooliumHost(Uri.parse('https://not-schoolium.ir/')), isFalse);
    expect(isSchooliumHost(Uri.parse('mailto:hi@schoolium.ir')), isFalse);
  });

  test('isMainPageHttp5xx flags 5xx on main document and ignores API/4xx', () {
    final mainUri = Uri.parse('https://schoolium.ir/');
    expect(
      isMainPageHttp5xx(
        statusCode: 502,
        failedUri: Uri.parse('https://schoolium.ir/'),
        currentMainUri: mainUri,
      ),
      isTrue,
    );
    expect(
      isMainPageHttp5xx(
        statusCode: 500,
        failedUri: Uri.parse('https://schoolium.ir/api/requests'),
        currentMainUri: mainUri,
      ),
      isFalse,
    );
    expect(
      isMainPageHttp5xx(
        statusCode: 404,
        failedUri: Uri.parse('https://schoolium.ir/'),
        currentMainUri: mainUri,
      ),
      isFalse,
    );
  });
}
