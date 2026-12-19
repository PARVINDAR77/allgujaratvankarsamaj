import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config/app_config.dart';
import '../storage/secure_storage_service.dart';
import '../../features/auth/providers/auth_provider.dart';

class AuthInterceptor extends Interceptor {
  final SecureStorageService storage;
  final Ref ref;
  final Dio dio;

  AuthInterceptor(this.storage, this.ref, this.dio);

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    if (options.headers['Authorization'] == null) {
      final token = await storage.getToken();
      if (token != null && token.isNotEmpty) {
        options.headers['Authorization'] = 'Bearer $token';
      }
    }
    // Set default headers
    options.headers['Accept'] = 'application/json';
    options.headers['Content-Type'] = 'application/json';
    super.onRequest(options, handler);
  }

  @override
  void onResponse(Response response, ResponseInterceptorHandler handler) {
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
        // If it completely fails, set data to an empty map to avoid type errors
        response.data = <String, dynamic>{};
      }
    }
    super.onResponse(response, handler);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) async {
    final status = err.response?.statusCode;
    final path = err.requestOptions.path;
    final skipRetry = err.requestOptions.extra['skipAuthRetry'] == true;
    final isAuthEndpoint = path.contains('/auth/login') ||
        path.contains('/auth/register') ||
        path.contains('/auth/refresh-mobile');

    if (status == 401 && !isAuthEndpoint) {
      if (!kIsWeb && !skipRetry) {
        // Mobile one-time login: silently recover session via refresh token instead of logging out
        try {
          final recovered = await ref
              .read(authNotifierProvider.notifier)
              .tryRecoverMobileSession();
          if (recovered) {
            final freshToken = await storage.getToken();
            if (freshToken != null && freshToken.isNotEmpty) {
              final retryOpts = err.requestOptions;
              retryOpts.headers['Authorization'] = 'Bearer $freshToken';
              retryOpts.extra['skipAuthRetry'] = true;
              final retryRes = await dio.fetch(retryOpts);
              return handler.resolve(retryRes);
            }
          }
        } catch (_) {}
        return handler.next(err);
      }

      if (kIsWeb) {
        // Website keeps exact existing 401 logout behavior
        ref.read(authNotifierProvider.notifier).logout();
      }
    }
    super.onError(err, handler);
  }
}

final dioProvider = Provider<Dio>((ref) {
  final storage = ref.watch(secureStorageServiceProvider);

  final dio = Dio(
    BaseOptions(
      baseUrl: AppConfig.baseUrl,
      connectTimeout: AppConfig.connectTimeout,
      receiveTimeout: AppConfig.receiveTimeout,
    ),
  );

  dio.interceptors.add(AuthInterceptor(storage, ref, dio));

  // For debugging in development (debug mode only)
  if (kDebugMode && AppConfig.environment == 'development') {
    dio.interceptors.add(LogInterceptor(
      request: true,
      requestHeader: true,
      requestBody: true,
      responseHeader: true,
      responseBody: true,
      error: true,
    ));
  }

  return dio;
});
