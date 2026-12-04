import 'dart:async';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';
import 'package:path_provider/path_provider.dart';

/// The Lune server this app talks to (the same one the website uses).
const String kBaseUrl = 'https://lune-testapp.vercel.app';

class ApiError implements Exception {
  ApiError(this.message, [this.status = 0]);
  final String message;
  final int status;
  @override
  String toString() => message;
}

/// Talks to Lune's /api with the same sign-in cookie a browser would keep. Every request carries the
/// site's Origin, like a page on the site, so the sign-in proxy accepts it.
class Api {
  Api._();
  static final Api instance = Api._();

  late final Dio _dio;
  late final PersistCookieJar _jar;

  /// "name=value; …" for the site, for images and audio that load outside Dio (members-only pictures).
  String cookieHeader = '';

  Future<void> init() async {
    final dir = await getApplicationSupportDirectory();
    _jar = PersistCookieJar(storage: FileStorage('${dir.path}/cookies/'));
    _dio = Dio(BaseOptions(
      baseUrl: kBaseUrl,
      connectTimeout: const Duration(seconds: 20),
      receiveTimeout: const Duration(seconds: 40),
      headers: {'Origin': kBaseUrl, 'Accept': 'application/json'},
      validateStatus: (_) => true,
    ));
    _dio.interceptors.add(CookieManager(_jar));
    await _refreshCookieHeader();
  }

  Future<void> _refreshCookieHeader() async {
    final cookies = await _jar.loadForRequest(Uri.parse(kBaseUrl));
    cookieHeader = cookies.map((c) => '${c.name}=${c.value}').join('; ');
  }

  Map<String, String> get imageHeaders => cookieHeader.isEmpty ? const {} : {'Cookie': cookieHeader};

  /// A path from the server ("/api/media/…") as a full address.
  static String abs(String? url) {
    if (url == null || url.isEmpty) return '';
    if (url.startsWith('/')) return '$kBaseUrl$url';
    return url;
  }

  Future<dynamic> _send(String method, String path, {Object? body, Map<String, dynamic>? query, Options? options}) async {
    Response<dynamic> res;
    try {
      res = await _dio.request<dynamic>(path, data: body, queryParameters: query, options: (options ?? Options()).copyWith(method: method));
    } on DioException catch (e) {
      throw ApiError(e.type == DioExceptionType.connectionTimeout || e.type == DioExceptionType.receiveTimeout
          ? 'The server took too long. Check your connection and try again.'
          : 'The server could not be reached. Check your connection and try again.');
    }
    if (res.headers.map.containsKey('set-cookie')) unawaited(_refreshCookieHeader());
    final status = res.statusCode ?? 0;
    if (status >= 400) {
      final data = res.data;
      final message = data is Map && data['message'] is String ? data['message'] as String : 'Something went wrong (error $status). Please try again.';
      throw ApiError(message, status);
    }
    return res.data;
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) => _send('GET', path, query: query);
  Future<dynamic> post(String path, [Object? body]) => _send('POST', path, body: body ?? const <String, dynamic>{});
  Future<dynamic> patch(String path, Object body) => _send('PATCH', path, body: body);
  Future<dynamic> delete(String path) => _send('DELETE', path);

  /// Sends raw bytes (a picture or a voice note) with its content type and any extra headers.
  Future<dynamic> upload(String path, Uint8List bytes, String contentType, {Map<String, String> headers = const {}}) => _send(
        'POST',
        path,
        body: Stream<List<int>>.value(bytes),
        options: Options(headers: {Headers.contentTypeHeader: contentType, Headers.contentLengthHeader: bytes.length, ...headers}),
      );

  /// Uploads a picture to /api/media and returns its `/api/media/{id}` path.
  Future<String> uploadMedia(Uint8List bytes, String contentType) async {
    final data = await upload('/api/media', bytes, contentType);
    return (data as Map)['url'] as String;
  }

  Future<void> clearCookies() async {
    await _jar.deleteAll();
    cookieHeader = '';
  }
}

final api = Api.instance;
