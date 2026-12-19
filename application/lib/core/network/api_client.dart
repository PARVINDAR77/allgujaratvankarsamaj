import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config/app_config.dart';
import '../storage/secure_storage_service.dart';
import '../../features/auth/providers/auth_provider.dart';

/// Centralized Dio client provider. All repositories must use this.
/// Do NOT create a second Dio() instance in any repository or datasource.
final apiClientProvider = Provider<Dio>((ref) {
  final storage = ref.watch(secureStorageServiceProvider);
  return _buildDioClient(storage, ref);
});

Dio _buildDioClient(SecureStorageService storage, Ref ref) {
  final dio = Dio(
    BaseOptions(
      baseUrl: AppConfig.baseUrl,
      connectTimeout: AppConfig.connectTimeout,
      receiveTimeout: AppConfig.receiveTimeout,
      sendTimeout: AppConfig.sendTimeout,
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
      },
    ),
  );

  // Auth interceptor — automatically attaches Bearer token when present
  // and on mobile (!kIsWeb) seamlessly recovers from 401 via rolling refresh token.
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (options, handler) async {
        if (options.headers['Authorization'] == null) {
          final token = await storage.getToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
        }
        return handler.next(options);
      },
      onResponse: (response, handler) {
        if (response.data is String) {
          final str = response.data as String;
          try {
            final start = str.indexOf(RegExp(r'[{[]'));
            final end = str.lastIndexOf(RegExp(r'[}\]]'));
            if (start != -1 && end != -1 && end >= start) {
              final jsonStr = str.substring(start, end + 1);
              response.data = jsonDecode(jsonStr);
            } else {
              response.data = jsonDecode(str);
            }
          } catch (e) {
            print('JSON Decode Error: $e. Raw response: ${response.data}');
            response.data = <String, dynamic>{};
          }
        }
        return handler.next(response);
      },
      onError: (DioException e, handler) async {
        final status = e.response?.statusCode;
        final path = e.requestOptions.path;
        final skipRetry = e.requestOptions.extra['skipAuthRetry'] == true;
        final isAuthEndpoint = path.contains('/auth/login') ||
            path.contains('/auth/register') ||
            path.contains('/auth/refresh-mobile');

        if (!kIsWeb && status == 401 && !skipRetry && !isAuthEndpoint) {
          try {
            final recovered = await ref
                .read(authNotifierProvider.notifier)
                .tryRecoverMobileSession();
            if (recovered) {
              final freshToken = await storage.getToken();
              if (freshToken != null && freshToken.isNotEmpty) {
                final retryOpts = e.requestOptions;
                retryOpts.headers['Authorization'] = 'Bearer $freshToken';
                retryOpts.extra['skipAuthRetry'] = true;
                final retryResponse = await dio.fetch(retryOpts);
                return handler.resolve(retryResponse);
              }
            }
          } catch (_) {
            // Fall through to original error handler
          }
        }
        return handler.next(e);
      },
    ),
  );

  // Request/response logging — development only in debug mode.
  if (kDebugMode && AppConfig.isDevelopment) {
    dio.interceptors.add(
      LogInterceptor(
        requestBody: true,
        responseBody: true,
        requestHeader: false,
        logPrint: (obj) => debugPrint('[API] $obj'),
      ),
    );
  }

  return dio;
}
