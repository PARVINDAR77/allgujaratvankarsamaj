import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

class SecureStorageService {
  final FlutterSecureStorage _storage = const FlutterSecureStorage(
    aOptions: AndroidOptions(
      encryptedSharedPreferences: true,
      resetOnError: true,
    ),
  );

  static const String keyToken = 'jwt_token';
  static const String keyRefreshToken = 'mobile_refresh_token';
  static const String keyUser = 'user_data';
  static const String keyRememberedId = 'remembered_login_identifier';
  static const String keyRememberMeEnabled = 'remember_me_enabled';
  static const String keyLoginLockedUntilMs = 'login_locked_until_ms';
  static const String keyLoginLockoutStage = 'login_lockout_stage';

  static int? _extractJwtExpSeconds(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return null;
      final normalized = base64Url.normalize(parts[1]);
      final decoded = utf8.decode(base64Url.decode(normalized));
      final data = jsonDecode(decoded);
      if (data is! Map<String, dynamic>) return null;
      final exp = data['exp'];
      if (exp is int) return exp;
      if (exp is num) return exp.toInt();
      if (exp is String) return int.tryParse(exp);
      return null;
    } catch (_) {
      return null;
    }
  }

  /// Resolves the best token across secure storage and SharedPreferences on mobile
  /// so a stale expired token in one store can never shadow a fresher valid token
  /// written to the other store.
  static String? pickBestJwt(String? secureToken, String? prefsToken) {
    final s = secureToken?.trim();
    final p = prefsToken?.trim();
    final hasS = s != null && s.isNotEmpty;
    final hasP = p != null && p.isNotEmpty;
    if (!hasS && !hasP) return null;
    if (hasS && !hasP) return s;
    if (!hasS && hasP) return p;
    if (s == p) return s;

    final sExp = _extractJwtExpSeconds(s!);
    final pExp = _extractJwtExpSeconds(p!);
    if (sExp != null && pExp != null) {
      return pExp >= sExp ? p : s;
    }
    if (pExp != null && sExp == null) return p;
    return s;
  }

  Future<void> clearRememberedIdentifier() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(keyRememberedId);
      await prefs.setBool(keyRememberMeEnabled, false);
    } catch (e) {
      debugPrint('[Storage] clearRememberedIdentifier error: $e');
    }
  }

  Future<void> saveLoginLockout(int lockedUntilMs, int stage) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setInt(keyLoginLockedUntilMs, lockedUntilMs);
      await prefs.setInt(keyLoginLockoutStage, stage);
    } catch (e) {
      debugPrint('[Storage] saveLoginLockout error: $e');
    }
  }

  Future<Map<String, int>?> getLoginLockout() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final lockedUntilMs = prefs.getInt(keyLoginLockedUntilMs);
      if (lockedUntilMs == null) return null;
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      if (lockedUntilMs <= nowMs) {
        await clearLoginLockout();
        return null;
      }
      final stage = prefs.getInt(keyLoginLockoutStage) ?? 1;
      return {
        'lockedUntilMs': lockedUntilMs,
        'stage': stage,
      };
    } catch (e) {
      debugPrint('[Storage] getLoginLockout error: $e');
      return null;
    }
  }

  Future<void> clearLoginLockout() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(keyLoginLockedUntilMs);
      await prefs.remove(keyLoginLockoutStage);
    } catch (e) {
      debugPrint('[Storage] clearLoginLockout error: $e');
    }
  }

  Future<void> saveRememberedIdentifier(String identifier, bool enabled) async {
    // Manual credential entry is enforced; always purge legacy remembered IDs.
    await clearRememberedIdentifier();
  }

  Future<Map<String, dynamic>> getRememberedIdentifier() async {
    await clearRememberedIdentifier();
    return {
      'identifier': '',
      'enabled': false,
    };
  }

  Future<void> saveToken(String token) async {
    final trimmed = token.trim();
    try {
      await _storage.write(key: keyToken, value: trimmed);
    } catch (e) {
      debugPrint('[Storage] Secure storage write error: $e');
      // Prevent stale expired value in keystore from shadowing the fresh SharedPreferences token
      try {
        await _storage.delete(key: keyToken);
      } catch (_) {}
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(keyToken, trimmed);
    } catch (e) {
      debugPrint('[Storage] SharedPreferences write error: $e');
    }
  }

  Future<String?> getToken() async {
    // On Web, keep existing SharedPreferences-backed localStorage behavior untouched
    if (kIsWeb) {
      try {
        final prefs = await SharedPreferences.getInstance();
        final token = prefs.getString(keyToken);
        if (token != null && token.trim().isNotEmpty) {
          return token.trim();
        }
      } catch (e) {
        debugPrint('[Storage] Web SharedPreferences read error: $e');
      }
      try {
        final token = await _storage.read(key: keyToken);
        if (token != null && token.trim().isNotEmpty) {
          return token.trim();
        }
      } catch (_) {}
      return null;
    }

    // On Mobile (!kIsWeb), read both stores and pick the freshest valid JWT
    String? secureTok;
    String? prefsTok;
    try {
      secureTok = await _storage.read(key: keyToken);
    } catch (e) {
      debugPrint('[Storage] Secure storage read error: $e');
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      prefsTok = prefs.getString(keyToken);
    } catch (e) {
      debugPrint('[Storage] SharedPreferences read error: $e');
    }

    final best = pickBestJwt(secureTok, prefsTok);
    if (best != null) {
      // Self-heal whichever store fell behind
      if (prefsTok?.trim() != best) {
        try {
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString(keyToken, best);
        } catch (_) {}
      }
      if (secureTok?.trim() != best) {
        try {
          await _storage.write(key: keyToken, value: best);
        } catch (_) {}
      }
    }
    return best;
  }

  Future<void> deleteToken() async {
    try {
      await _storage.delete(key: keyToken);
    } catch (_) {}
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(keyToken);
    } catch (_) {}
  }

  /// Mobile-only rolling refresh token persistence (strictly no-op on Web).
  Future<void> saveRefreshToken(String token) async {
    if (kIsWeb) return;
    final trimmed = token.trim();
    if (trimmed.isEmpty) return;
    try {
      await _storage.write(key: keyRefreshToken, value: trimmed);
    } catch (e) {
      debugPrint('[Storage] Secure storage refresh token write error: $e');
      try {
        await _storage.delete(key: keyRefreshToken);
      } catch (_) {}
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(keyRefreshToken, trimmed);
    } catch (e) {
      debugPrint('[Storage] SharedPreferences refresh token write error: $e');
    }
  }

  Future<String?> getRefreshToken() async {
    if (kIsWeb) return null;
    String? secureTok;
    String? prefsTok;
    try {
      secureTok = await _storage.read(key: keyRefreshToken);
    } catch (e) {
      debugPrint('[Storage] Secure storage refresh token read error: $e');
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      prefsTok = prefs.getString(keyRefreshToken);
    } catch (e) {
      debugPrint('[Storage] SharedPreferences refresh token read error: $e');
    }
    final best = pickBestJwt(secureTok, prefsTok);
    if (best != null) {
      if (prefsTok?.trim() != best) {
        try {
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString(keyRefreshToken, best);
        } catch (_) {}
      }
      if (secureTok?.trim() != best) {
        try {
          await _storage.write(key: keyRefreshToken, value: best);
        } catch (_) {}
      }
    }
    return best;
  }

  Future<void> deleteRefreshToken() async {
    try {
      await _storage.delete(key: keyRefreshToken);
    } catch (_) {}
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(keyRefreshToken);
    } catch (_) {}
  }

  Future<void> saveUserData(Map<String, dynamic> data) async {
    final raw = jsonEncode(data);
    try {
      await _storage.write(key: keyUser, value: raw);
    } catch (e) {
      debugPrint('[Storage] Secure storage user write error: $e');
      try {
        await _storage.delete(key: keyUser);
      } catch (_) {}
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(keyUser, raw);
    } catch (e) {
      debugPrint('[Storage] SharedPreferences user write error: $e');
    }
  }

  Future<Map<String, dynamic>?> getUserData() async {
    String? raw;
    if (kIsWeb) {
      try {
        final prefs = await SharedPreferences.getInstance();
        raw = prefs.getString(keyUser);
      } catch (e) {
        debugPrint('[Storage] Web SharedPreferences user read error: $e');
      }
    }

    if (raw == null || raw.trim().isEmpty) {
      try {
        final prefs = await SharedPreferences.getInstance();
        raw = prefs.getString(keyUser);
      } catch (_) {}
    }

    if (raw == null || raw.trim().isEmpty) {
      try {
        raw = await _storage.read(key: keyUser);
      } catch (e) {
        debugPrint('[Storage] Secure storage user read error: $e');
      }
    }

    if (raw != null && raw.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map<String, dynamic>) {
          return decoded;
        } else if (decoded is Map) {
          return Map<String, dynamic>.from(decoded);
        }
      } catch (e) {
        debugPrint('[Storage] User data parse error: $e');
      }
    }
    return null;
  }

  Future<void> deleteUserData() async {
    try {
      await _storage.delete(key: keyUser);
    } catch (_) {}
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(keyUser);
    } catch (_) {}
  }
}
