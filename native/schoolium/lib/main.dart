import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

const String kSchooliumOrigin = 'https://schoolium.ir';
const String kSchooliumAppVersion = '1.0.0';
const String kSchooliumUaToken = 'SchooliumApp/$kSchooliumAppVersion';

/// Appends the Schoolium native WebView token (`SchooliumApp/<version>`) to the
/// platform User-Agent so the web app disables its Service Worker and web
/// Adtrace SDK (avoiding double-counting and letting native offline UI work).
String buildSchooliumUserAgent(String? platformUa) {
  final base = (platformUa ?? '').trim();
  if (base.isEmpty) return kSchooliumUaToken;
  if (base.contains('SchooliumApp/')) return base;
  return '$base $kSchooliumUaToken';
}

/// Returns true for schoolium.ir and its subdomains (e.g. demo/dashboard/room).
bool isSchooliumHost(Uri uri) {
  if (uri.scheme != 'https' && uri.scheme != 'http') return false;
  final host = uri.host.toLowerCase();
  return host == 'schoolium.ir' || host.endsWith('.schoolium.ir');
}

/// Returns true when an HTTP 5xx response belongs to the main document
/// (not a sub-resource or XHR API call).
bool isMainPageHttp5xx({
  required int? statusCode,
  required Uri? failedUri,
  required Uri currentMainUri,
}) {
  if (statusCode == null || statusCode < 500) return false;
  if (failedUri == null) return true;
  if (failedUri.path.startsWith('/api/')) return false;
  final sameHost =
      failedUri.host.toLowerCase() == currentMainUri.host.toLowerCase();
  final samePath = failedUri.path == currentMainUri.path ||
      (failedUri.path.isEmpty && currentMainUri.path == '/') ||
      (failedUri.path == '/' && currentMainUri.path.isEmpty);
  return sameHost && samePath;
}

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SchooliumApp());
}

class SchooliumApp extends StatelessWidget {
  const SchooliumApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'اسکولیوم',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorSchemeSeed: const Color(0xFF1F6B3A),
        useMaterial3: true,
      ),
      builder: (context, child) => Directionality(
        textDirection: TextDirection.rtl,
        child: child ?? const SizedBox.shrink(),
      ),
      home: const SchooliumWebViewPage(),
    );
  }
}

class SchooliumWebViewPage extends StatefulWidget {
  const SchooliumWebViewPage({super.key});

  @override
  State<SchooliumWebViewPage> createState() => _SchooliumWebViewPageState();
}

class _SchooliumWebViewPageState extends State<SchooliumWebViewPage> {
  final Uri _initialUri = Uri.parse(kSchooliumOrigin);
  Uri _currentMainUri = Uri.parse(kSchooliumOrigin);
  WebViewController? _controller;
  bool _canGoBack = false;
  bool _loading = true;
  String? _errorTitle;
  String? _errorDetail;

  @override
  void initState() {
    super.initState();
    unawaited(_initWebView());
  }

  Future<void> _initWebView() async {
    final controller = WebViewController();
    await controller.setJavaScriptMode(JavaScriptMode.unrestricted);
    final baseUa = await controller.getUserAgent();
    await controller.setUserAgent(buildSchooliumUserAgent(baseUa));

    await controller.setNavigationDelegate(
      NavigationDelegate(
        onPageStarted: (url) {
          final parsed = Uri.tryParse(url);
          if (parsed != null && isSchooliumHost(parsed)) {
            _currentMainUri = parsed;
          }
          if (mounted) {
            setState(() {
              _loading = true;
              _errorTitle = null;
              _errorDetail = null;
            });
          }
        },
        onPageFinished: (_) {
          if (mounted) {
            setState(() => _loading = false);
            unawaited(_syncCanGoBack());
          }
        },
        onWebResourceError: (error) {
          if (error.isForMainFrame != true || !mounted) return;
          setState(() {
            _loading = false;
            _errorTitle = 'اتصال به اینترنت برقرار نشد';
            _errorDetail =
                'لطفاً اتصال اینترنت خود را بررسی کنید و دوباره تلاش کنید.';
          });
        },
        onHttpError: (HttpResponseError error) {
          final status = error.response?.statusCode;
          if (!isMainPageHttp5xx(
                statusCode: status,
                failedUri: error.request?.uri,
                currentMainUri: _currentMainUri,
              ) ||
              !mounted) {
            return;
          }
          setState(() {
            _loading = false;
            _errorTitle = 'خطای موقت سرور ($status)';
            _errorDetail =
                'سرور اسکولیوم موقتاً در دسترس نیست. چند لحظه بعد دوباره تلاش کنید.';
          });
        },
        onNavigationRequest: (request) async {
          final uri = Uri.tryParse(request.url);
          if (uri == null) return NavigationDecision.prevent;
          if (!request.isMainFrame ||
              request.url == 'about:blank' ||
              isSchooliumHost(uri)) {
            return NavigationDecision.navigate;
          }
          if ({'https', 'http', 'mailto', 'tel'}.contains(uri.scheme)) {
            await _openExternal(uri);
          }
          return NavigationDecision.prevent;
        },
      ),
    );

    if (!mounted) return;
    setState(() => _controller = controller);
    await controller.loadRequest(_initialUri);
  }

  Future<void> _openExternal(Uri uri) async {
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('امکان باز کردن لینک در مرورگر نبود.')),
      );
    }
  }

  Future<void> _syncCanGoBack() async {
    final controller = _controller;
    if (controller == null) return;
    final canGoBack = await controller.canGoBack();
    if (mounted) {
      setState(() => _canGoBack = canGoBack);
    }
  }

  Future<void> _retry() async {
    final controller = _controller;
    if (controller == null) {
      await _initWebView();
      return;
    }
    setState(() {
      _loading = true;
      _errorTitle = null;
      _errorDetail = null;
    });
    await controller.loadRequest(_currentMainUri);
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_canGoBack,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          unawaited(_controller?.goBack());
        }
      },
      child: Scaffold(
        body: SafeArea(
          child: Stack(
            children: [
              if (_errorTitle != null)
                _OfflineErrorView(
                  title: _errorTitle!,
                  detail: _errorDetail ?? '',
                  onRetry: _retry,
                )
              else if (_controller != null)
                WebViewWidget(controller: _controller!),
              if (_loading && _errorTitle == null)
                const LinearProgressIndicator(minHeight: 3),
            ],
          ),
        ),
      ),
    );
  }
}

class _OfflineErrorView extends StatelessWidget {
  const _OfflineErrorView({
    required this.title,
    required this.detail,
    required this.onRetry,
  });

  final String title;
  final String detail;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 360),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.wifi_off_rounded,
                size: 56,
                color: theme.colorScheme.primary,
              ),
              const SizedBox(height: 16),
              Text(
                title,
                textAlign: TextAlign.center,
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                detail,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium,
              ),
              const SizedBox(height: 20),
              FilledButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('تلاش مجدد'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
