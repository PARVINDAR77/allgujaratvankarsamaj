import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:application/core/storage/secure_storage_service.dart';
import 'package:application/features/auth/providers/auth_provider.dart';
import 'package:application/features/government_employees/data/datasources/govt_employee_remote_datasource.dart';
import 'package:application/features/government_employees/data/models/govt_employee_model.dart';
import 'package:application/features/government_employees/data/models/govt_employee_query.dart';
import 'package:application/features/government_employees/providers/govt_employees_provider.dart';
import 'package:application/shared/models/pagination_meta.dart';
import 'package:application/shared/models/profile_model.dart';
import 'package:application/shared/utils/location_filter_helper.dart';

class _InMemorySecureStorage extends SecureStorageService {
  String? token;
  String? refreshToken;
  Map<String, dynamic>? userData;

  @override
  Future<void> saveToken(String value) async {
    token = value;
  }

  @override
  Future<String?> getToken() async => token;

  @override
  Future<void> deleteToken() async {
    token = null;
  }

  @override
  Future<void> saveRefreshToken(String value) async {
    refreshToken = value;
  }

  @override
  Future<String?> getRefreshToken() async => refreshToken;

  @override
  Future<void> deleteRefreshToken() async {
    refreshToken = null;
  }

  @override
  Future<void> saveUserData(Map<String, dynamic> data) async {
    userData = Map<String, dynamic>.from(data);
  }

  @override
  Future<Map<String, dynamic>?> getUserData() async =>
      userData == null ? null : Map<String, dynamic>.from(userData!);

  @override
  Future<void> deleteUserData() async {
    userData = null;
  }

  @override
  Future<void> clearLoginLockout() async {}
}

String _makeJwt({
  required String sub,
  required String email,
  required DateTime exp,
  String role = 'USER',
  bool isVerified = true,
  bool hasProfile = true,
}) {
  final header = base64Url.encode(utf8.encode(jsonEncode({'alg': 'HS256', 'typ': 'JWT'})));
  final payload = base64Url.encode(utf8.encode(jsonEncode({
    'sub': sub,
    'email': email,
    'role': role,
    'isVerified': isVerified,
    'hasProfile': hasProfile,
    'exp': exp.millisecondsSinceEpoch ~/ 1000,
  })));
  return '$header.$payload.signature';
}

class _FakeGovtDatasource extends GovtEmployeeRemoteDatasource {
  int callCount = 0;

  _FakeGovtDatasource() : super(Dio());

  @override
  Future<PaginatedResponse<GovtEmployeeModel>> fetchGovtEmployees(GovtEmployeeQuery query) async {
    final myCall = ++callCount;
    // Make first call slower than second call to test out-of-order response guard
    await Future.delayed(Duration(milliseconds: myCall == 1 ? 80 : 10));
    final emp = GovtEmployeeModel(
      id: 'emp-$myCall',
      profileId: 'prof-$myCall',
      fullName: query.districtId ?? 'Default',
      gender: 'MALE',
      maritalStatus: 'NEVER_MARRIED',
      employmentType: query.employmentType ?? 'STATE_GOVT',
      departmentName: 'Education',
      departmentGujaratiName: 'શિક્ષણ',
      designationName: 'Teacher',
      designationGujaratiName: 'શિક્ષક',
      isVerified: true,
      isFeatured: false,
      districtName: query.districtId,
    );
    return PaginatedResponse<GovtEmployeeModel>(
      data: [emp],
      meta: const PaginationMeta(
        total: 1,
        page: 1,
        limit: 15,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      ),
    );
  }
}

void main() {
  group('Mobile-Only One-Time Persistent Login', () {
    test('hydrateMobileInitialState restores authenticated state for valid token', () async {
      final storage = _InMemorySecureStorage();
      final validToken = _makeJwt(
        sub: 'user-mobile-1',
        email: 'member@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 300)),
        isVerified: true,
        hasProfile: true,
      );
      await storage.saveToken(validToken);
      await storage.saveUserData({
        'id': 'user-mobile-1',
        'email': 'member@vankarsamaj.org',
        'role': 'USER',
        'status': 'ACTIVE',
        'isVerified': true,
        'hasProfile': true,
      });

      final state = await AuthNotifier.hydrateMobileInitialState(storage);

      expect(state.isAuthenticated, isTrue);
      expect(state.user?.id, 'user-mobile-1');
      expect(state.user?.isVerified, isTrue);
      expect(state.user?.hasProfile, isTrue);
    });

    test('hydrateMobileInitialState clears expired token and returns unauthenticated', () async {
      final storage = _InMemorySecureStorage();
      final expiredToken = _makeJwt(
        sub: 'user-expired',
        email: 'old@vankarsamaj.org',
        exp: DateTime.now().subtract(const Duration(hours: 1)),
      );
      await storage.saveToken(expiredToken);

      final state = await AuthNotifier.hydrateMobileInitialState(storage);

      expect(state.isAuthenticated, isFalse);
      expect(state.status, AuthStatus.unauthenticated);
      expect(storage.token, isNull);
    });

    test('mobile login sends clientPlatform=mobile and silently refreshes mobile token; web sends clientPlatform=web and never calls refresh-mobile', () async {
      final mobileRequests = <Map<String, dynamic>>[];
      final mobileDio = Dio();
      final refreshedToken = _makeJwt(
        sub: 'u-1',
        email: 'u1@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 365)),
      );

      mobileDio.interceptors.add(InterceptorsWrapper(
        onRequest: (options, handler) {
          mobileRequests.add({
            'path': options.path,
            'data': options.data,
            'platformHeader': options.headers['X-Client-Platform'],
          });
          if (options.path == '/auth/login') {
            return handler.resolve(Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'accessToken': refreshedToken,
                'user': {
                  'id': 'u-1',
                  'email': 'u1@vankarsamaj.org',
                  'role': 'USER',
                  'status': 'ACTIVE',
                  'isVerified': true,
                  'hasProfile': true,
                },
              },
            ));
          }
          if (options.path == '/auth/me') {
            return handler.resolve(Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'id': 'u-1',
                'email': 'u1@vankarsamaj.org',
                'role': 'USER',
                'status': 'ACTIVE',
                'isVerified': true,
                'hasProfile': true,
              },
            ));
          }
          if (options.path == '/auth/refresh-mobile') {
            return handler.resolve(Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'accessToken': refreshedToken,
                'expiresIn': '365d',
              },
            ));
          }
          return handler.resolve(Response(
            requestOptions: options,
            statusCode: 200,
            data: {'isVerified': true, 'hasProfile': true},
          ));
        },
      ));

      final mobileStorage = _InMemorySecureStorage();
      final mobileNotifier = AuthNotifier(mobileStorage, mobileDio, isWeb: false);
      final loggedIn = await mobileNotifier.login('u1@vankarsamaj.org', 'Secret123!');
      expect(loggedIn, isTrue);

      final loginCall = mobileRequests.firstWhere((r) => r['path'] == '/auth/login');
      expect((loginCall['data'] as Map)['clientPlatform'], 'mobile');
      expect(loginCall['platformHeader'], 'mobile');

      // Re-open mobile app (simulating next app launch): should call /auth/refresh-mobile
      mobileRequests.clear();
      final reopenedMobile = AuthNotifier(
        mobileStorage,
        mobileDio,
        initialState: await AuthNotifier.hydrateMobileInitialState(mobileStorage),
        isWeb: false,
      );
      await Future.delayed(const Duration(milliseconds: 50));
      expect(reopenedMobile.state.isAuthenticated, isTrue);
      expect(mobileRequests.any((r) => r['path'] == '/auth/refresh-mobile'), isTrue);

      // Web session: sends clientPlatform=web and NEVER calls /auth/refresh-mobile
      mobileRequests.clear();
      final webNotifier = AuthNotifier(mobileStorage, mobileDio, isWeb: true);
      await Future.delayed(const Duration(milliseconds: 50));
      expect(mobileRequests.any((r) => r['path'] == '/auth/refresh-mobile'), isFalse);

      await webNotifier.login('u1@vankarsamaj.org', 'Secret123!');
      final webLoginCall = mobileRequests.firstWhere((r) => r['path'] == '/auth/login');
      expect((webLoginCall['data'] as Map)['clientPlatform'], 'web');
      expect(webLoginCall['platformHeader'], 'web');
    });

    test('hydrateMobileInitialState keeps session alive when access token expired but valid mobile refreshToken exists', () async {
      final storage = _InMemorySecureStorage();
      final expiredAccess = _makeJwt(
        sub: 'user-refresh-1',
        email: 'member@vankarsamaj.org',
        exp: DateTime.now().subtract(const Duration(days: 2)),
      );
      final validRefresh = _makeJwt(
        sub: 'user-refresh-1',
        email: 'member@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 3650)),
      );
      await storage.saveToken(expiredAccess);
      await storage.saveRefreshToken(validRefresh);
      await storage.saveUserData({
        'id': 'user-refresh-1',
        'email': 'member@vankarsamaj.org',
        'role': 'USER',
        'status': 'ACTIVE',
        'isVerified': true,
        'hasProfile': true,
      });

      final state = await AuthNotifier.hydrateMobileInitialState(storage);

      expect(state.isAuthenticated, isTrue);
      expect(state.user?.id, 'user-refresh-1');
      expect(state.user?.isVerified, isTrue);
      expect(storage.refreshToken, validRefresh);
    });

    test('SecureStorageService.pickBestJwt prefers newer unexpired token over stale expired token', () {
      final stale = _makeJwt(
        sub: 'u1',
        email: 'u1@vankarsamaj.org',
        exp: DateTime.now().subtract(const Duration(hours: 2)),
      );
      final fresh = _makeJwt(
        sub: 'u1',
        email: 'u1@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 365)),
      );
      expect(SecureStorageService.pickBestJwt(stale, fresh), fresh);
      expect(SecureStorageService.pickBestJwt(fresh, stale), fresh);
    });

    test('mobile auto-recovers when access token expired via refreshToken, and logs out only if refresh also returns 401', () async {
      final storage = _InMemorySecureStorage();
      final expiredAccess = _makeJwt(
        sub: 'u-recover',
        email: 'recover@vankarsamaj.org',
        exp: DateTime.now().subtract(const Duration(hours: 1)),
      );
      final validRefresh = _makeJwt(
        sub: 'u-recover',
        email: 'recover@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 3650)),
      );
      final freshAccess = _makeJwt(
        sub: 'u-recover',
        email: 'recover@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 365)),
      );
      final rotatedRefresh = _makeJwt(
        sub: 'u-recover',
        email: 'recover@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 3650)),
      );

      await storage.saveToken(expiredAccess);
      await storage.saveRefreshToken(validRefresh);
      await storage.saveUserData({
        'id': 'u-recover',
        'email': 'recover@vankarsamaj.org',
        'role': 'ADMIN',
        'status': 'ACTIVE',
        'isVerified': true,
        'hasProfile': true,
      });

      final recoveryDio = Dio()
        ..interceptors.add(InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/refresh-mobile') {
              expect((options.data as Map)['refreshToken'], validRefresh);
              return handler.resolve(Response(
                requestOptions: options,
                statusCode: 200,
                data: {
                  'accessToken': freshAccess,
                  'refreshToken': rotatedRefresh,
                  'user': {
                    'id': 'u-recover',
                    'email': 'recover@vankarsamaj.org',
                    'role': 'ADMIN',
                    'status': 'ACTIVE',
                    'isVerified': true,
                    'hasProfile': true,
                  },
                },
              ));
            }
            return handler.resolve(Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'id': 'u-recover',
                'email': 'recover@vankarsamaj.org',
                'role': 'ADMIN',
                'status': 'ACTIVE',
                'isVerified': true,
                'hasProfile': true,
              },
            ));
          },
        ));

      final initialState = await AuthNotifier.hydrateMobileInitialState(storage);
      final notifier = AuthNotifier(
        storage,
        recoveryDio,
        initialState: initialState,
        isWeb: false,
      );
      await Future.delayed(const Duration(milliseconds: 60));

      expect(notifier.state.isAuthenticated, isTrue);
      expect(storage.token, freshAccess);
      expect(storage.refreshToken, rotatedRefresh);
    });

    test('mobile preserves session when offline (network error) and logs out on explicit 401', () async {
      final storage = _InMemorySecureStorage();
      final token = _makeJwt(
        sub: 'u-offline',
        email: 'offline@vankarsamaj.org',
        exp: DateTime.now().add(const Duration(days: 300)),
      );
      await storage.saveToken(token);

      // Offline Dio
      final offlineDio = Dio()
        ..interceptors.add(InterceptorsWrapper(
          onRequest: (options, handler) => handler.reject(
            DioException(
              requestOptions: options,
              type: DioExceptionType.connectionError,
              message: 'No internet',
            ),
          ),
        ));

      final initialState = await AuthNotifier.hydrateMobileInitialState(storage);
      final offlineNotifier = AuthNotifier(
        storage,
        offlineDio,
        initialState: initialState,
        isWeb: false,
      );
      await Future.delayed(const Duration(milliseconds: 50));
      expect(offlineNotifier.state.isAuthenticated, isTrue);
      expect(storage.token, isNotNull);

      // Explicit 401 Dio
      final revokedDio = Dio()
        ..interceptors.add(InterceptorsWrapper(
          onRequest: (options, handler) => handler.reject(
            DioException(
              requestOptions: options,
              response: Response(requestOptions: options, statusCode: 401),
              type: DioExceptionType.badResponse,
            ),
          ),
        ));

      final revokedNotifier = AuthNotifier(
        storage,
        revokedDio,
        initialState: initialState,
        isWeb: false,
      );
      await Future.delayed(const Duration(milliseconds: 50));
      expect(revokedNotifier.state.isAuthenticated, isFalse);
      expect(storage.token, isNull);
    });
  });

  group('All-Section Filter Helpers & Race Guards', () {
    test('ProfileModel.normalizeMaritalStatusToApi distinguishes Awaiting Divorce from Divorced', () {
      expect(
        ProfileModel.normalizeMaritalStatusToApi('Awaiting Divorce (છૂટાછેડા પ્રક્રિયા)'),
        'SEPARATED',
      );
      expect(
        ProfileModel.normalizeMaritalStatusToApi('Divorced (છૂટાછેડા થયેલ)'),
        'DIVORCED',
      );
      expect(
        ProfileModel.normalizeMaritalStatusToDisplay('Awaiting Divorce (છૂટાછેડા પ્રક્રિયા)'),
        contains('Awaiting Divorce'),
      );
    });

    test('LocationFilterHelper matches bilingual Gujarati names, spelling variants, and slash-separated districts', () {
      expect(
        LocationFilterHelper.matchesLocation('Ahmedabad (અમદાવાદ)', ['અમદાવાદ', 'Gujarat']),
        isTrue,
      );
      expect(
        LocationFilterHelper.matchesLocation('Vadodara', ['Baroda']),
        isTrue,
      );
      expect(
        LocationFilterHelper.matchesLocation('Kheda / Anand (ખેડા / આણંદ)', ['આણંદ']),
        isTrue,
      );
      expect(
        LocationFilterHelper.matchesLocation('Himmatnagar', ['Himatnagar, Sabarkantha']),
        isTrue,
      );
      expect(
        LocationFilterHelper.matchesLocation('All Gujarat (તમામ ગુજરાત)', ['Rajkot']),
        isTrue,
      );
      expect(
        LocationFilterHelper.matchesLocation('Surat', ['Rajkot']),
        isFalse,
      );
    });

    test('LocationFilterHelper.matchesSearchQuery handles uppercase, extra spaces, and multi-token search', () {
      expect(
        LocationFilterHelper.matchesSearchQuery('  Dr   Patel  ', ['Dr. Ramesh Patel', 'Ahmedabad']),
        isTrue,
      );
      expect(
        LocationFilterHelper.matchesSearchQuery('Patel Surat', ['Ramesh Patel', 'Ahmedabad']),
        isFalse,
      );
    });

    test('GovtEmployeesNotifier ignores stale out-of-order filter responses', () async {
      final datasource = _FakeGovtDatasource();
      final notifier = GovtEmployeesNotifier(datasource);
      // Immediately apply a second filter while the slow initial request is still in-flight
      await notifier.applyFilter(const GovtEmployeeQuery(districtId: 'Sabarkantha'));
      // Wait for slow call #1 to finish too
      await Future.delayed(const Duration(milliseconds: 120));

      expect(notifier.state.items.length, 1);
      expect(notifier.state.items.first.districtName, 'Sabarkantha');
    });
  });
}
