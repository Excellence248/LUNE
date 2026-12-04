import 'package:flutter/foundation.dart';

import 'api.dart';
import 'models.dart';

/// Who is signed in, whether they still need to confirm their age, and who they follow.
class Session extends ChangeNotifier {
  Profile? me;
  String? ageStatus;
  bool loading = true;
  Set<String> following = {};

  /// Called before signing out, so the phone stops getting this member's notifications.
  Future<void> Function()? beforeSignOut;

  bool get signedIn => me != null;

  Future<void> refresh() async {
    try {
      final data = asJson(await api.get('/api/me'));
      me = data['profile'] is Map ? Profile(asJson(data['profile'])) : null;
      ageStatus = data['ageStatus'] as String?;
      if (me != null) await loadFollowing();
    } catch (_) {
      // Offline: keep what we had.
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> loadFollowing() async {
    try {
      final ids = await api.get('/api/me/follows');
      following = ids is List ? ids.cast<String>().toSet() : {};
      notifyListeners();
    } catch (_) {}
  }

  Future<void> signIn(String email, String password) async {
    await api.post('/api/auth/sign-in/email', {'email': email.trim(), 'password': password});
    await refresh();
    if (me == null) throw ApiError('Signed in, but your profile could not be loaded. Try again.');
  }

  /// Returns false when the account needs its email confirmed first.
  Future<bool> signUp(String email, String password) async {
    final address = email.trim();
    final result = asJson(await api.post('/api/auth/sign-up/email', {
      'email': address,
      'password': password,
      'name': address.split('@').first,
      'callbackURL': '$kBaseUrl/auth/callback',
    }));
    if (result['token'] == null) return false;
    await refresh();
    return true;
  }

  Future<void> confirmAge(DateTime birthDate) async {
    final date = '${birthDate.year.toString().padLeft(4, '0')}-${birthDate.month.toString().padLeft(2, '0')}-${birthDate.day.toString().padLeft(2, '0')}';
    final data = asJson(await api.post('/api/me/age', {'birth_date': date}));
    ageStatus = data['ageStatus'] as String?;
    notifyListeners();
  }

  Future<void> signOut() async {
    try {
      await beforeSignOut?.call();
    } catch (_) {}
    try {
      await api.post('/api/auth/sign-out');
    } catch (_) {}
    try {
      await api.post('/api/session/sign-out');
    } catch (_) {}
    await api.clearCookies();
    me = null;
    ageStatus = null;
    following = {};
    notifyListeners();
  }

  Future<void> setFollowing(String profileId, bool active) async {
    await api.post('/api/follows/$profileId', {'active': active});
    if (active) {
      following.add(profileId);
    } else {
      following.remove(profileId);
    }
    notifyListeners();
  }
}
