import 'package:flutter/foundation.dart';
import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/auth_models.dart';
import '../../../core/storage/secure_storage_service.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_failure.dart';

enum AuthStatus { initial, authenticated, unauthenticated, loading, error }

class AuthState {
  final AuthStatus status;
  final UserModel? user;
  final String? errorMessage;
  final DateTime? lockedUntil;
  final int? remainingSeconds;
  final int? remainingAttempts;
  final int? maxAttempts;
  final int? lockoutStage;
  final int? lockoutDurationMinutes;
  final int? nextLockoutMinutes;
  final bool isLoginLocked;

  const AuthState({
    required this.status,
    this.user,
    this.errorMessage,
    this.lockedUntil,
    this.remainingSeconds,
    this.remainingAttempts,
    this.maxAttempts,
    this.lockoutStage,
    this.lockoutDurationMinutes,
    this.nextLockoutMinutes,
    this.isLoginLocked = false,
  });

  factory AuthState.initial() => const AuthState(status: AuthStatus.initial);
  factory AuthState.authenticated(UserModel user) => AuthState(status: AuthStatus.authenticated, user: user);
  factory AuthState.unauthenticated() => const AuthState(status: AuthStatus.unauthenticated);
  factory AuthState.loading() => const AuthState(status: AuthStatus.loading);
  factory AuthState.error(
    String message, {
    DateTime? lockedUntil,
    int? remainingSeconds,
    int? remainingAttempts,
    int? maxAttempts,
    int? lockoutStage,
    int? lockoutDurationMinutes,
    int? nextLockoutMinutes,
    bool isLoginLocked = false,
  }) =>
      AuthState(
        status: AuthStatus.error,
        errorMessage: message,
        lockedUntil: lockedUntil,
        remainingSeconds: remainingSeconds,
        remainingAttempts: remainingAttempts,
        maxAttempts: maxAttempts,
        lockoutStage: lockoutStage,
        lockoutDurationMinutes: lockoutDurationMinutes,
        nextLockoutMinutes: nextLockoutMinutes,
        isLoginLocked: isLoginLocked,
      );

  AuthState copyWith({
    AuthStatus? status,
    UserModel? user,
    String? errorMessage,
    DateTime? lockedUntil,
    int? remainingSeconds,
    int? remainingAttempts,
    int? maxAttempts,
    int? lockoutStage,
    int? lockoutDurationMinutes,
    int? nextLockoutMinutes,
    bool? isLoginLocked,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: user ?? this.user,
      errorMessage: errorMessage ?? this.errorMessage,
      lockedUntil: lockedUntil ?? this.lockedUntil,
      remainingSeconds: remainingSeconds ?? this.remainingSeconds,
      remainingAttempts: remainingAttempts ?? this.remainingAttempts,
      maxAttempts: maxAttempts ?? this.maxAttempts,
      lockoutStage: lockoutStage ?? this.lockoutStage,
      lockoutDurationMinutes: lockoutDurationMinutes ?? this.lockoutDurationMinutes,
      nextLockoutMinutes: nextLockoutMinutes ?? this.nextLockoutMinutes,
      isLoginLocked: isLoginLocked ?? this.isLoginLocked,
    );
  }

  bool get isAuthenticated => status == AuthStatus.authenticated;
}

final secureStorageServiceProvider = Provider<SecureStorageService>((ref) {
  return SecureStorageService();
});

/// Optional pre-hydrated auth state injected at app startup on mobile (!kIsWeb)
/// so previously logged-in mobile users bypass the login screen immediately.
final initialAuthStateProvider = Provider<AuthState?>((ref) => null);

class AuthNotifier extends StateNotifier<AuthState> {
  final SecureStorageService _storage;
  final Dio _dio;
  final bool _isWeb;
  Future<bool>? _inFlightMobileRefresh;
  DateTime? _lastSilentRefreshAt;

  AuthNotifier(
    this._storage,
    this._dio, {
    AuthState? initialState,
    bool isWeb = kIsWeb,
  })  : _isWeb = isWeb,
        super(initialState ?? AuthState.initial()) {
    _checkAuth();
  }

  static Map<String, dynamic>? _decodeJwtPayloadMap(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 3) return null;
      final normalized = base64Url.normalize(parts[1]);
      final decoded = utf8.decode(base64Url.decode(normalized));
      final data = jsonDecode(decoded);
      return data is Map<String, dynamic> ? data : null;
    } catch (e) {
      debugPrint('[Auth] JWT Decode error: $e');
      return null;
    }
  }

  static DateTime? getJwtExpiry(String token) {
    final data = _decodeJwtPayloadMap(token);
    if (data == null || data['exp'] == null) return null;
    final expSeconds = data['exp'] is int
        ? data['exp'] as int
        : int.tryParse(data['exp'].toString());
    if (expSeconds == null) return null;
    return DateTime.fromMillisecondsSinceEpoch(expSeconds * 1000);
  }

  static bool isJwtUnexpired(String token) {
    final data = _decodeJwtPayloadMap(token);
    if (data == null) return false;
    final expDate = getJwtExpiry(token);
    if (expDate != null && DateTime.now().isAfter(expDate)) {
      return false;
    }
    return true;
  }

  /// Decodes a JWT payload and checks expiration. Returns null if invalid or expired.
  static UserModel? decodeJwtToken(String token) {
    final data = _decodeJwtPayloadMap(token);
    if (data == null) return null;

    // Check token expiration if 'exp' is present
    final expDate = getJwtExpiry(token);
    if (expDate != null && DateTime.now().isAfter(expDate)) {
      debugPrint('[Auth] JWT Token expired at $expDate');
      return null;
    }

    return UserModel(
      id: data['sub']?.toString() ?? '',
      email: data['email']?.toString() ?? '',
      role: data['role']?.toString() ?? 'USER',
      status: 'ACTIVE',
      isVerified: data['isVerified'] == true,
      hasProfile: data['hasProfile'] == true,
    );
  }

  /// Mobile-only startup pre-hydration: restores a previously logged-in session
  /// synchronously before runApp() so the login screen NEVER appears again on mobile,
  /// even if the access token expired and needs background rotation via refreshToken.
  static Future<AuthState> hydrateMobileInitialState(
    SecureStorageService storage,
  ) async {
    try {
      final token = await storage.getToken();
      final refreshToken = await storage.getRefreshToken();

      UserModel? decodedUser;
      if (token != null && token.trim().isNotEmpty) {
        decodedUser = decodeJwtToken(token);
      }

      // If access token is missing or expired, fall back to a valid mobile refreshToken
      final hasValidRefresh =
          refreshToken != null && refreshToken.trim().isNotEmpty && isJwtUnexpired(refreshToken);

      if (decodedUser == null && !hasValidRefresh) {
        await storage.deleteToken();
        await storage.deleteRefreshToken();
        await storage.deleteUserData();
        return AuthState.unauthenticated();
      }

      UserModel? resolvedUser = decodedUser;
      try {
        final cachedData = await storage.getUserData();
        if (cachedData != null) {
          final cachedUser = UserModel.fromJson(cachedData);
          if (decodedUser == null) {
            final refreshSub = _decodeJwtPayloadMap(refreshToken!)?['sub']?.toString() ?? '';
            if (refreshSub.isEmpty || cachedUser.id == refreshSub) {
              resolvedUser = cachedUser;
            }
          } else if (cachedUser.id == decodedUser.id ||
              (decodedUser.email.isNotEmpty && cachedUser.email == decodedUser.email)) {
            resolvedUser = cachedUser.copyWith(
              hasProfile: cachedUser.hasProfile || decodedUser.hasProfile,
              isVerified: cachedUser.isVerified || decodedUser.isVerified,
            );
          }
        }
      } catch (e) {
        debugPrint('[Auth] Mobile hydrate cached user error: $e');
      }

      if (resolvedUser == null && hasValidRefresh) {
        final refreshData = _decodeJwtPayloadMap(refreshToken!);
        resolvedUser = UserModel(
          id: refreshData?['sub']?.toString() ?? '',
          email: '',
          role: 'USER',
          status: 'ACTIVE',
          isVerified: false,
          hasProfile: false,
        );
      }

      if (resolvedUser == null) {
        return AuthState.unauthenticated();
      }

      return AuthState.authenticated(resolvedUser);
    } catch (e) {
      debugPrint('[Auth] Mobile hydrate error: $e');
      return AuthState.unauthenticated();
    }
  }

  UserModel? _decodeToken(String token) => decodeJwtToken(token);

  /// Single-flight mobile-only session refresh/recovery.
  /// Returns `true` when fresh tokens were saved, `false` otherwise.
  /// Only logs the user out if the server explicitly responds with 401/403
  /// (e.g. account deactivated, deleted, or password changed).
  Future<bool> tryRecoverMobileSession({UserModel? fallbackUser}) async {
    if (_isWeb) return false;
    final existing = _inFlightMobileRefresh;
    if (existing != null) return existing;

    final future = _executeMobileRefresh(fallbackUser: fallbackUser);
    _inFlightMobileRefresh = future;
    try {
      return await future;
    } finally {
      if (identical(_inFlightMobileRefresh, future)) {
        _inFlightMobileRefresh = null;
      }
    }
  }

  Future<bool> _executeMobileRefresh({UserModel? fallbackUser}) async {
    try {
      final refreshToken = await _storage.getRefreshToken();
      final accessToken = await _storage.getToken();

      final hasRefresh = refreshToken != null && refreshToken.trim().isNotEmpty;
      final hasAccess = accessToken != null && accessToken.trim().isNotEmpty;
      if (!hasRefresh && !hasAccess) {
        return false;
      }

      final res = await _dio.post(
        '/auth/refresh-mobile',
        data: {
          if (hasRefresh) 'refreshToken': refreshToken.trim(),
        },
        options: Options(
          headers: {
            'X-Client-Platform': 'mobile',
            if (hasAccess) 'Authorization': 'Bearer ${accessToken.trim()}',
          },
          extra: const {'skipAuthRetry': true},
        ),
      );

      final data = res.data;
      if (data is Map<String, dynamic>) {
        final newAccess = data['accessToken']?.toString();
        final newRefresh = data['refreshToken']?.toString();

        if (newAccess != null && newAccess.trim().isNotEmpty) {
          await _storage.saveToken(newAccess.trim());
        } else {
          return false;
        }
        if (newRefresh != null && newRefresh.trim().isNotEmpty) {
          await _storage.saveRefreshToken(newRefresh.trim());
        }

        final baseUser = fallbackUser ?? state.user ?? _decodeToken(newAccess.trim());
        final userData = data['user'];
        UserModel? merged;
        if (userData is Map<String, dynamic>) {
          final refreshedUser = UserModel.fromJson(userData);
          merged = refreshedUser.copyWith(
            hasProfile: refreshedUser.hasProfile || (baseUser?.hasProfile ?? false),
            isVerified: refreshedUser.isVerified || (baseUser?.isVerified ?? false),
          );
        } else {
          merged = baseUser;
        }

        if (merged != null) {
          if (mounted) {
            state = AuthState.authenticated(merged);
          }
          await _storage.saveUserData(merged.toJson());
        }

        _lastSilentRefreshAt = DateTime.now();
        return true;
      }
      return false;
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      if (code == 401 || code == 403) {
        debugPrint('[Auth] Mobile refresh explicitly rejected ($code) — clearing session');
        await _storage.deleteToken();
        await _storage.deleteRefreshToken();
        await _storage.deleteUserData();
        if (mounted) {
          state = AuthState.unauthenticated();
        }
        return false;
      }
      // Offline / timeout / 5xx: NEVER log out on mobile
      debugPrint('[Auth] Silent mobile token refresh deferred (network/server): $e');
      return false;
    } catch (e) {
      debugPrint('[Auth] Silent mobile token refresh skipped: $e');
      return false;
    }
  }

  /// Called on mobile (!kIsWeb) whenever the app resumes from background.
  /// Keeps the rolling session evergreen without ever flashing the login screen.
  Future<void> onMobileAppResumed() async {
    if (_isWeb || !state.isAuthenticated) return;
    final token = await _storage.getToken();
    final refreshToken = await _storage.getRefreshToken();
    final needsUpgrade = refreshToken == null || refreshToken.trim().isEmpty;
    final expiry = token != null ? getJwtExpiry(token) : null;
    final expiringSoon =
        expiry == null || expiry.isBefore(DateTime.now().add(const Duration(days: 30)));
    final cooledDown = _lastSilentRefreshAt == null ||
        DateTime.now().difference(_lastSilentRefreshAt!) >= const Duration(hours: 6);

    if (needsUpgrade || expiringSoon || cooledDown) {
      await tryRecoverMobileSession();
    }
  }

  Future<void> _checkAuth() async {
    try {
      var token = await _storage.getToken();
      final refreshToken = _isWeb ? null : await _storage.getRefreshToken();
      final hasValidRefresh =
          !_isWeb && refreshToken != null && refreshToken.trim().isNotEmpty && isJwtUnexpired(refreshToken);

      if (token == null || token.trim().isEmpty) {
        if (hasValidRefresh) {
          // Access token missing on mobile, but valid refreshToken exists -> recover silently!
          final recovered = await tryRecoverMobileSession();
          if (recovered) {
            token = await _storage.getToken();
          } else {
            return;
          }
        } else {
          await _storage.deleteUserData();
          state = AuthState.unauthenticated();
          return;
        }
      }

      var decodedUser = token != null ? _decodeToken(token) : null;
      if (decodedUser == null) {
        if (hasValidRefresh) {
          // Access token expired on mobile -> rotate seamlessly via refreshToken without showing login
          final recovered = await tryRecoverMobileSession();
          if (recovered) {
            token = await _storage.getToken();
            decodedUser = token != null ? _decodeToken(token) : state.user;
          } else {
            // If offline/5xx, stay authenticated on mobile; if explicit 401, already unauthenticated
            return;
          }
        } else {
          // Token is invalid or expired, clean up
          await _storage.deleteToken();
          await _storage.deleteRefreshToken();
          await _storage.deleteUserData();
          state = AuthState.unauthenticated();
          return;
        }
      }

      if (decodedUser == null) {
        return;
      }

      // Check for cached user data in storage (0ms latency on startup/refresh)
      UserModel? resolvedUser;
      try {
        final cachedData = await _storage.getUserData();
        if (cachedData != null) {
          final cachedUser = UserModel.fromJson(cachedData);
          if (cachedUser.id == decodedUser.id ||
              (decodedUser.email.isNotEmpty && cachedUser.email == decodedUser.email)) {
            resolvedUser = cachedUser;
            // If cached user already has a profile or is verified, immediately set authenticated
            if (resolvedUser.hasProfile || resolvedUser.isVerified) {
              state = AuthState.authenticated(resolvedUser);
            }
          }
        }
      } catch (e) {
        debugPrint('[Auth] Error reading cached user: $e');
      }

      if (!_isWeb) {
        // On mobile one-time login: stay authenticated immediately from local token/cache
        // so the login page NEVER reappears even while offline or refreshing in background.
        final immediateUser = resolvedUser ?? decodedUser;
        if (!state.isAuthenticated) {
          state = AuthState.authenticated(immediateUser);
        }
      } else {
        // On web: keep existing loading check before redirecting
        if (!state.isAuthenticated) {
          state = AuthState.loading();
        }
      }

      // Fetch fresh user profile details from /auth/me
      bool refreshedDuringCheck = false;
      try {
        final meRes = await _dio.get(
          '/auth/me',
          options: Options(extra: const {'skipAuthRetry': true}),
        );
        if (meRes.data != null && meRes.data is Map<String, dynamic>) {
          final meUser = UserModel.fromJson(meRes.data);
          final effectiveHasProfile = meUser.hasProfile || (resolvedUser?.hasProfile ?? false) || decodedUser.hasProfile;
          final effectiveIsVerified = meUser.isVerified || (resolvedUser?.isVerified ?? false) || decodedUser.isVerified;
          resolvedUser = meUser.copyWith(
            hasProfile: effectiveHasProfile,
            isVerified: effectiveIsVerified,
          );
        }
      } on DioException catch (e) {
        if (e.response?.statusCode == 401) {
          if (!_isWeb) {
            // On mobile, FIRST attempt silent recovery via mobile refresh token before logging out!
            final recovered = await tryRecoverMobileSession(fallbackUser: resolvedUser ?? decodedUser);
            if (recovered) {
              refreshedDuringCheck = true;
              try {
                final retryMe = await _dio.get(
                  '/auth/me',
                  options: Options(extra: const {'skipAuthRetry': true}),
                );
                if (retryMe.data != null && retryMe.data is Map<String, dynamic>) {
                  final meUser = UserModel.fromJson(retryMe.data);
                  resolvedUser = meUser.copyWith(
                    hasProfile: meUser.hasProfile || (resolvedUser?.hasProfile ?? false),
                    isVerified: meUser.isVerified || (resolvedUser?.isVerified ?? false),
                  );
                }
              } catch (_) {}
            } else {
              // If refresh got explicit 401, state is already unauthenticated; if offline, keep session
              return;
            }
          } else {
            // On web: keep exact existing 401 logout behavior
            await _storage.deleteToken();
            await _storage.deleteUserData();
            state = AuthState.unauthenticated();
            return;
          }
        } else {
          debugPrint('[Auth] /auth/me fetch error (keeping session): $e');
        }
      } catch (e) {
        debugPrint('[Auth] /auth/me fetch error: $e');
      }

      // If still not verified or hasProfile is false, cross-check /verifications/my-status
      if (resolvedUser == null || !resolvedUser.isVerified || !resolvedUser.hasProfile) {
        try {
          final vRes = await _dio.get('/verifications/my-status');
          if (vRes.data != null && vRes.data is Map<String, dynamic>) {
            final isVer = vRes.data['isVerified'] == true ||
                vRes.data['isVerified'] == 1 ||
                vRes.data['isVerified'] == 'true';
            final bool rawHasProfile = vRes.data['hasProfile'] == true ||
                vRes.data['hasProfile'] == 1 ||
                vRes.data['hasProfile'] == 'true';
            final hasProf = rawHasProfile || isVer;

            resolvedUser = (resolvedUser ?? decodedUser).copyWith(
              isVerified: isVer || (resolvedUser?.isVerified ?? false),
              hasProfile: hasProf || (resolvedUser?.hasProfile ?? false),
            );
          }
        } catch (_) {}
      }

      // Fallback check to /profiles/me
      if (resolvedUser == null || !resolvedUser.hasProfile) {
        try {
          final pRes = await _dio.get('/profiles/me');
          if (pRes.data != null && pRes.data is Map<String, dynamic>) {
            final isVer = pRes.data['isVerified'] == true || pRes.data['isVerified'] == 1 || pRes.data['isVerified'] == 'true';
            final hasProf = (pRes.data['id'] != null && pRes.data['id'].toString().isNotEmpty) || isVer;
            resolvedUser = (resolvedUser ?? decodedUser).copyWith(
              isVerified: isVer || (resolvedUser?.isVerified ?? false),
              hasProfile: hasProf || (resolvedUser?.hasProfile ?? false),
            );
          }
        } catch (_) {}
      }

      final finalUser = resolvedUser ?? decodedUser;
      state = AuthState.authenticated(finalUser);
      await _storage.saveUserData(finalUser.toJson());

      // On mobile only (!kIsWeb), silently renew rolling 365d access + 10y refresh token
      if (!_isWeb && !refreshedDuringCheck) {
        await tryRecoverMobileSession(fallbackUser: finalUser);
      }
      return;
    } catch (e) {
      debugPrint('[Auth] JWT auth check error: $e');
      if (!_isWeb && state.isAuthenticated) {
        // Preserve already-hydrated mobile session on unexpected local error
        return;
      }
    }
    state = AuthState.unauthenticated();
  }

  Future<void> updateUser(UserModel user) async {
    state = AuthState.authenticated(user);
    try {
      await _storage.saveUserData(user.toJson());
    } catch (e) {
      debugPrint('[Auth] Error saving updated user: $e');
    }
  }

  int? _parseInt(dynamic value) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    if (value is String) return int.tryParse(value);
    return null;
  }

  Future<bool> login(String email, String password) async {
    state = AuthState.loading();
    try {
      final identifier = email.trim();
      final isEmail = identifier.contains('@');
      final platform = _isWeb ? 'web' : 'mobile';
      final payload = <String, dynamic>{
        if (isEmail) 'email': identifier else 'phone': identifier,
        'password': password,
        'clientPlatform': platform,
      };

      final response = await _dio.post(
        '/auth/login',
        data: payload,
        options: Options(headers: {'X-Client-Platform': platform}),
      );

      final token = response.data['accessToken'];
      final refreshToken = response.data['refreshToken']?.toString();
      if (token != null) {
        await _storage.saveToken(token);
        if (!_isWeb && refreshToken != null && refreshToken.trim().isNotEmpty) {
          await _storage.saveRefreshToken(refreshToken.trim());
        }
        await _storage.clearLoginLockout();
        var user = _decodeToken(token);
        final userData = response.data['user'];
        if (userData is Map<String, dynamic>) {
          user = UserModel.fromJson(userData);
        }
        if (user != null) {
          state = AuthState.authenticated(user);
          await _storage.saveUserData(user.toJson());
          checkVerificationStatus();
          return true;
        } else {
          state = AuthState.error('Failed to decode user token. Invalid token format.');
          return false;
        }
      }
      
      // If we reach here, token was null
      final rawData = response.data.toString();
      final preview = rawData.length > 100 ? rawData.substring(0, 100) + '...' : rawData;
      state = AuthState.error('Missing accessToken in response. Raw: $preview');
      return false;
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      dynamic rawData = e.response?.data;
      if (rawData is String) {
        try {
          rawData = jsonDecode(rawData);
        } catch (_) {}
      }
      final Map<String, dynamic>? body = rawData is Map
          ? Map<String, dynamic>.from(rawData)
          : null;

      final lockedUntilStr = body?['lockedUntil']?.toString();
      final lockedUntil = lockedUntilStr != null ? DateTime.tryParse(lockedUntilStr) : null;
      final remainingSeconds = _parseInt(body?['remainingSeconds']);
      final remainingAttempts = _parseInt(body?['remainingAttempts']);
      final maxAttempts = _parseInt(body?['maxAttempts']);
      final lockoutStage = _parseInt(body?['lockoutStage']);
      final lockoutDurationMinutes = _parseInt(body?['lockoutDurationMinutes']);
      final nextLockoutMinutes = _parseInt(body?['nextLockoutMinutes']);

      final isLocked = e.response?.statusCode == 429 ||
          (lockedUntil != null && lockedUntil.isAfter(DateTime.now())) ||
          (remainingSeconds != null && remainingSeconds > 0);

      if (isLocked) {
        final targetMs = lockedUntil?.millisecondsSinceEpoch ??
            (DateTime.now().millisecondsSinceEpoch + ((remainingSeconds ?? 300) * 1000));
        await _storage.saveLoginLockout(targetMs, lockoutStage ?? 1);
      }

      state = AuthState.error(
        failure.message,
        lockedUntil: lockedUntil,
        remainingSeconds: remainingSeconds,
        remainingAttempts: remainingAttempts,
        maxAttempts: maxAttempts,
        lockoutStage: lockoutStage,
        lockoutDurationMinutes: lockoutDurationMinutes,
        nextLockoutMinutes: nextLockoutMinutes,
        isLoginLocked: isLocked,
      );
      return false;
    } catch (e) {
      state = AuthState.error('An unexpected error occurred: $e');
      return false;
    }
  }

  Future<Map<String, dynamic>> sendRegistrationOtp({
    required String name,
    required String phone,
    required String email,
  }) async {
    try {
      final res = await _dio.post('/auth/register/send-otp', data: {
        'name': name.trim(),
        'phone': phone.trim(),
        'email': email.trim(),
      });
      return {
        'success': true,
        'message': res.data['message'] ?? 'ચકાસણી કોડ મોકલવામાં આવ્યા છે',
        'maskedPhone': res.data['maskedPhone'] ?? phone,
        'maskedEmail': res.data['maskedEmail'] ?? email,
        'expiresInSeconds': res.data['expiresInSeconds'] ?? 600,
        'resendCooldownSeconds': res.data['resendCooldownSeconds'] ?? 60,
        'maxAttempts': res.data['maxAttempts'] ?? 4,
        'emailConfigured': res.data['emailConfigured'] == true,
        'smsDelivered': res.data['smsDelivered'] != false,
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {
        'success': false,
        'message': failure.message,
        'isLocked': e.response?.statusCode == 429,
        'remainingSeconds': e.response?.data is Map ? e.response?.data['remainingSeconds'] : null,
      };
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> verifyRegistrationOtp({
    required String phone,
    required String email,
    required String phoneOtp,
    required String emailOtp,
  }) async {
    try {
      final res = await _dio.post('/auth/register/verify-otp', data: {
        'phone': phone.trim(),
        'email': email.trim(),
        'phoneOtp': phoneOtp.trim(),
        'emailOtp': emailOtp.trim(),
      });
      return {
        'success': true,
        'verified': true,
        'registrationToken': res.data['registrationToken'],
        'message': res.data['message'] ?? 'ચકાસણી સફળ થઈ છે',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {
        'success': false,
        'message': failure.message,
        'isLocked': e.response?.statusCode == 429,
        'remainingSeconds': e.response?.data is Map ? e.response?.data['remainingSeconds'] : null,
      };
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> sendProfileContactOtp({
    String? name,
    String? phone,
    String? email,
    String? channel,
  }) async {
    try {
      final payload = <String, dynamic>{
        if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
        if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
        if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
        if (channel != null && channel.isNotEmpty) 'channel': channel,
        if (state.user?.id != null && state.user!.id.isNotEmpty) 'userId': state.user!.id,
      };
      final res = await _dio.post('/auth/profile/send-contact-otp', data: payload);
      return {
        'success': true,
        'message': res.data['message'] ?? 'ચકાસણી કોડ મોકલવામાં આવ્યા છે',
        'maskedPhone': res.data['maskedPhone'] ?? phone,
        'maskedEmail': res.data['maskedEmail'] ?? email,
        'channel': res.data['channel'] ?? channel ?? 'BOTH',
        'expiresInSeconds': res.data['expiresInSeconds'] ?? 600,
        'resendCooldownSeconds': res.data['resendCooldownSeconds'] ?? 40,
        'maxAttempts': res.data['maxAttempts'] ?? 4,
        'emailConfigured': true,
        'smsDelivered': res.data['smsDelivered'] != false,
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {
        'success': false,
        'message': failure.message,
        'isLocked': e.response?.statusCode == 429,
        'remainingSeconds': e.response?.data is Map ? e.response?.data['remainingSeconds'] : null,
      };
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> verifyProfileContactOtp({
    String? phone,
    String? email,
    String? phoneOtp,
    String? emailOtp,
  }) async {
    try {
      final payload = <String, dynamic>{
        if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
        if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
        if (phoneOtp != null && phoneOtp.trim().isNotEmpty) 'phoneOtp': phoneOtp.trim(),
        if (emailOtp != null && emailOtp.trim().isNotEmpty) 'emailOtp': emailOtp.trim(),
        if (state.user?.id != null && state.user!.id.isNotEmpty) 'userId': state.user!.id,
      };
      final res = await _dio.post('/auth/profile/verify-contact-otp', data: payload);
      final isPhVer = res.data['isPhoneVerified'] == true;
      final isEmVer = res.data['isEmailVerified'] == true;

      if (state.user != null) {
        state = state.copyWith(
          user: state.user!.copyWith(
            phone: (phone != null && phone.trim().isNotEmpty) ? phone.trim() : state.user!.phone,
            email: (email != null && email.trim().isNotEmpty) ? email.trim() : state.user!.email,
            isPhoneVerified: isPhVer ? true : state.user!.isPhoneVerified,
            isEmailVerified: isEmVer ? true : state.user!.isEmailVerified,
          ),
        );
      }

      return {
        'success': true,
        'verified': true,
        'isPhoneVerified': isPhVer,
        'isEmailVerified': isEmVer,
        'message': res.data['message'] ?? 'ચકાસણી સફળ થઈ',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {
        'success': false,
        'message': failure.message,
        'isLocked': e.response?.statusCode == 429,
        'remainingSeconds': e.response?.data is Map ? e.response?.data['remainingSeconds'] : null,
      };
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<bool> register(
    String email,
    String password, {
    String? phone,
    String? name,
    String? gender,
    String? registrationToken,
  }) async {
    state = AuthState.loading();
    try {
      await _dio.post('/auth/register', data: {
        'email': email,
        'password': password,
        if (phone != null) 'phone': phone,
        if (name != null) 'name': name,
        if (gender != null) 'gender': gender,
        if (registrationToken != null) 'registrationToken': registrationToken,
      });
      // Immediately log in after successful registration
      return await login(phone ?? email, password);
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      state = AuthState.error(failure.message);
      return false;
    } catch (e) {
      state = AuthState.error('An unexpected error occurred: $e');
      return false;
    }
  }

  Future<bool> checkVerificationStatus() async {
    if (!mounted || !state.isAuthenticated || state.user == null) return false;
    try {
      final res = await _dio.get('/verifications/my-status');
      if (!mounted || state.user == null) return false;
      if (res.data != null && res.data is Map<String, dynamic>) {
        final isVerified = res.data['isVerified'] == true ||
            res.data['isVerified'] == 1 ||
            res.data['isVerified'] == 'true';
        final bool rawHasProfile = res.data['hasProfile'] == true ||
            res.data['hasProfile'] == 1 ||
            res.data['hasProfile'] == 'true';
        final hasProfile = rawHasProfile || isVerified;
        if (state.user!.isVerified != isVerified || state.user!.hasProfile != hasProfile) {
          final updated = state.user!.copyWith(
            isVerified: isVerified,
            hasProfile: hasProfile,
          );
          if (mounted) {
            state = AuthState.authenticated(updated);
          }
          await _storage.saveUserData(updated.toJson());
        }
        return isVerified;
      }
    } catch (e) {
      if (!mounted) return false;
      try {
        final res = await _dio.get('/profiles/me');
        if (!mounted || state.user == null) return false;
        if (res.data != null && res.data is Map<String, dynamic>) {
          final isVerified = res.data['isVerified'] == true ||
              res.data['isVerified'] == 1 ||
              res.data['isVerified'] == 'true';
          final hasProfile = (res.data['id'] != null && res.data['id'].toString().isNotEmpty) || isVerified;
          if (state.user!.isVerified != isVerified || state.user!.hasProfile != hasProfile) {
            final updated = state.user!.copyWith(
              isVerified: isVerified,
              hasProfile: hasProfile,
            );
            if (mounted) {
              state = AuthState.authenticated(updated);
            }
            await _storage.saveUserData(updated.toJson());
          }
          return isVerified;
        }
      } catch (_) {}
    }
    if (!mounted) return false;
    return state.user?.isVerified ?? false;
  }

  Future<void> logout() async {
    await _storage.deleteToken();
    await _storage.deleteRefreshToken();
    await _storage.deleteUserData();
    if (mounted) {
      state = AuthState.unauthenticated();
    }
  }

  Future<Map<String, dynamic>> requestPasswordReset(String identifier) async {
    try {
      final res = await _dio.post('/auth/forgot-password', data: {
        'identifier': identifier.trim(),
      });
      return {
        'success': true,
        'message': res.data['message'] ?? 'ચકાસણી કોડ મોકલવામાં આવ્યો છે',
        'maskedContact': res.data['maskedContact'],
        'channel': res.data['channel'],
        'resendCooldownSeconds': res.data['resendCooldownSeconds'] ?? 60,
        'maxAttempts': res.data['maxAttempts'] ?? 4,
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {
        'success': false,
        'message': failure.message,
        'isLocked': e.response?.statusCode == 429,
        'remainingSeconds': e.response?.data is Map ? e.response?.data['remainingSeconds'] : null,
      };
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> verifyResetCode({
    required String identifier,
    required String code,
  }) async {
    try {
      final res = await _dio.post('/auth/verify-reset-code', data: {
        'identifier': identifier.trim(),
        'code': code.trim(),
      });
      return {
        'success': true,
        'verified': true,
        'resetToken': res.data['resetToken'],
        'message': res.data['message'] ?? 'ચકાસણી સફળ',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {
        'success': false,
        'message': failure.message,
        'isLocked': e.response?.statusCode == 429,
        'remainingSeconds': e.response?.data is Map ? e.response?.data['remainingSeconds'] : null,
      };
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> resetPassword({
    required String identifier,
    required String code,
    required String newPassword,
  }) async {
    try {
      final res = await _dio.post('/auth/reset-password', data: {
        'identifier': identifier.trim(),
        'code': code.trim(),
        'newPassword': newPassword,
      });
      await _storage.clearLoginLockout();
      return {
        'success': true,
        'message': res.data['message'] ?? 'પાસવર્ડ સફળતાપૂર્વક બદલાઈ ગયો છે',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {'success': false, 'message': failure.message};
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> updatePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    try {
      final res = await _dio.post('/auth/change-password', data: {
        'currentPassword': currentPassword,
        'newPassword': newPassword,
      });
      return {
        'success': true,
        'message': res.data != null && res.data['message'] != null
            ? res.data['message']
            : 'પાસવર્ડ સફળતાપૂર્વક અપડેટ થયો છે (Password updated successfully)',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {'success': false, 'message': failure.message};
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> deleteAccount() async {
    try {
      final res = await _dio.delete('/auth/account/me');
      await logout();
      return {
        'success': true,
        'message': res.data['message'] ?? 'એકાઉન્ટ સફળતાપૂર્વક કાઢી નાખવામાં આવ્યું છે',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {'success': false, 'message': failure.message};
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  Future<Map<String, dynamic>> deleteProfile() async {
    try {
      final res = await _dio.delete('/profiles/me');
      if (state.user != null) {
        state = AuthState.authenticated(state.user!.copyWith(
          hasProfile: false,
          isVerified: false,
        ));
      }
      return {
        'success': true,
        'message': res.data['message'] ?? 'પ્રોફાઇલ સફળતાપૂર્વક કાઢી નાખવામાં આવી છે',
      };
    } on DioException catch (e) {
      final failure = _mapDioException(e);
      return {'success': false, 'message': failure.message};
    } catch (e) {
      return {'success': false, 'message': 'ભૂલ: $e'};
    }
  }

  ApiFailure _mapDioException(DioException e) {
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout) {
      return const ApiFailure(
        type: ApiFailureType.networkTimeout,
        message: 'Connection timed out. Please check your internet.',
      );
    }
    if (e.type == DioExceptionType.connectionError) {
      return const ApiFailure(
        type: ApiFailureType.noConnection,
        message: 'સર્વર સાથે કનેક્ટ થઈ શકતું નથી. કૃપા કરીને થોડીવાર પછી ફરી પ્રયાસ કરો. (Server connection error)',
      );
    }
    final statusCode = e.response?.statusCode;
    if (statusCode != null) {
      dynamic data = e.response?.data;
      if (data is String) {
        try {
          data = jsonDecode(data);
        } catch (_) {}
      }
      final serverMessage = (data is Map<String, dynamic>) ? data['message'] : null;
      final messageString = serverMessage is List ? serverMessage.first : serverMessage?.toString();
      return ApiFailure.fromStatusCode(statusCode, messageString);
    }
    return ApiFailure(
      type: ApiFailureType.unknown,
      message: e.message ?? 'An unexpected error occurred.',
    );
  }
}

final authNotifierProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  final storage = ref.watch(secureStorageServiceProvider);
  final dio = ref.watch(apiClientProvider);
  final initialState = ref.watch(initialAuthStateProvider);
  return AuthNotifier(storage, dio, initialState: initialState);
});
