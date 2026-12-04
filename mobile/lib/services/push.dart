import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import '../core/api.dart';

/// Phone notifications through Firebase Cloud Messaging. While the app is closed Android shows them
/// itself; while it's open they're shown here. Tapping one opens what it's about (a chat, a post…).
/// Without the Firebase config file in the build, all of this quietly does nothing.
class PushService {
  PushService(this.openUrl);
  final void Function(String url) openUrl;

  bool available = false;
  String? _token;
  final _local = FlutterLocalNotificationsPlugin();
  StreamSubscription<String>? _refresh;

  static const _channel = AndroidNotificationChannel('lune', 'Lune', description: 'Messages, replies, likes and follows', importance: Importance.high);
  static const _calls = AndroidNotificationChannel('calls', 'Calls', description: 'Incoming voice and video calls', importance: Importance.max);

  Future<void> init() async {
    try {
      await Firebase.initializeApp();
    } catch (_) {
      return; // Built without google-services.json: no phone notifications.
    }
    available = true;
    await _local.initialize(
      settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
      onDidReceiveNotificationResponse: (r) { if (r.payload?.isNotEmpty == true) openUrl(r.payload!); },
    );
    final android = _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(_channel);
    await android?.createNotificationChannel(_calls);

    FirebaseMessaging.onMessage.listen((message) {
      final n = message.notification;
      if (n == null) return;
      final urgent = message.data['urgent'] == '1';
      _local.show(
        id: (message.data['tag'] ?? message.messageId ?? '').hashCode,
        title: n.title,
        body: n.body,
        notificationDetails: NotificationDetails(android: AndroidNotificationDetails(urgent ? 'calls' : 'lune', urgent ? 'Calls' : 'Lune', importance: urgent ? Importance.max : Importance.high, priority: Priority.high,
            tag: message.data['tag'] as String?, fullScreenIntent: urgent)),
        payload: message.data['url'] as String?,
      );
    });
    FirebaseMessaging.onMessageOpenedApp.listen((m) { final url = m.data['url']; if (url is String && url.isNotEmpty) openUrl(url); });
    final first = await FirebaseMessaging.instance.getInitialMessage();
    final url = first?.data['url'];
    if (url is String && url.isNotEmpty) Timer(const Duration(milliseconds: 600), () => openUrl(url));
  }

  /// Asks permission (Android 13+) and registers this phone for the signed-in member.
  Future<void> register() async {
    if (!available) return;
    try {
      final settings = await FirebaseMessaging.instance.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      _token = await FirebaseMessaging.instance.getToken();
      if (_token != null) await api.post('/api/push/device', {'token': _token, 'platform': 'android'});
      _refresh ??= FirebaseMessaging.instance.onTokenRefresh.listen((token) {
        _token = token;
        api.post('/api/push/device', {'token': token, 'platform': 'android'}).catchError((_) => null);
      });
    } catch (_) {}
  }

  /// Before signing out: this phone stops getting the member's notifications.
  Future<void> unregister() async {
    if (!available || _token == null) return;
    try {
      await api.post('/api/push/device-remove', {'token': _token});
    } catch (_) {}
  }
}
