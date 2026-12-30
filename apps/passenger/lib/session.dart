import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:njia_api_client/njia_api_client.dart';

/// The signed-in passenger and their API client.
///
/// Tokens persist in shared preferences, so a restart resumes the session —
/// and the live trip is recovered through `GET /v1/trips/active`.
class AppSession extends ChangeNotifier {
  AppSession._(this.api, this._user);

  static const _tokensKey = 'njia.passenger.tokens';
  static const _userKey = 'njia.passenger.user';

  final NjiaApi api;
  User? _user;

  User? get user => _user;
  bool get signedIn => _user != null;

  /// The core's origin. The Android emulator reaches the host through
  /// 10.0.2.2; a physical device needs the host's LAN address.
  static Uri coreUrl({String override = ''}) {
    const fromEnv = bool.fromEnvironment('NJIA_CORE_URL');
    if (override.isNotEmpty) {
      return Uri.parse(override);
    }
    if (fromEnv) {
      return Uri.parse(const String.fromEnvironment('NJIA_CORE_URL'));
    }
    return Uri.parse('http://10.0.2.2:4000');
  }

  /// Loads a saved session, if the tokens are still there.
  static Future<AppSession> load({
    String coreUrlOverride = '',
    http.Client? httpClient,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final tokensRaw = prefs.getString(_tokensKey);
    final userRaw = prefs.getString(_userKey);
    Tokens? tokens;
    User? user;
    if (tokensRaw != null) {
      try {
        tokens = Tokens.fromJson(
          (jsonDecode(tokensRaw) as Map).cast<String, dynamic>(),
        );
      } catch (_) {}
    }
    if (userRaw != null) {
      try {
        final m = (jsonDecode(userRaw) as Map).cast<String, dynamic>();
        user = User(
          id: m['id'] as String,
          phone: m['phone'] as String,
          role: m['role'] as String,
        );
      } catch (_) {}
    }
    return AppSession._(
      NjiaApi(
        baseUrl: coreUrl(override: coreUrlOverride),
        tokens: tokens,
        client: httpClient,
        onTokensChanged: (t) =>
            prefs.setString(_tokensKey, jsonEncode(t.toJson())),
      ),
      user,
    );
  }

  /// Signs in and stores the tokens.
  Future<void> signIn(User user, Tokens tokens) async {
    _user = user;
    api.setTokens(tokens);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokensKey, jsonEncode(tokens.toJson()));
    await prefs.setString(
      _userKey,
      jsonEncode({'id': user.id, 'phone': user.phone, 'role': user.role}),
    );
    notifyListeners();
  }

  /// Signs out; the refresh family stays alive on the server until it expires.
  Future<void> signOut() async {
    _user = null;
    api.setTokens(null);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokensKey);
    await prefs.remove(_userKey);
    notifyListeners();
  }
}
