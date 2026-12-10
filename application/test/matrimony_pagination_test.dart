import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:application/shared/models/pagination_meta.dart';
import 'package:application/features/profile/data/datasources/profile_remote_data_source.dart';
import 'package:application/features/profile/data/repositories/profile_repository.dart';
import 'package:application/features/profile/providers/profile_provider.dart';

Map<String, dynamic> _mockProfileJson(String id, String firstName, String gender) => {
      'id': id,
      'userId': 'user-$id',
      'firstName': firstName,
      'lastName': 'Vankar',
      'gender': gender,
      'dateOfBirth': '1997-04-15T00:00:00.000Z',
      'maritalStatus': 'NEVER_MARRIED',
      'city': 'Ahmedabad',
      'state': 'Ahmedabad',
      'nativePlace': '35 Gam Pargana',
      'education': 'B.Tech',
      'occupation': 'Private Sector',
      'isVerified': true,
      'showInMatrimony': true,
    };

void main() {
  group('PaginationMeta fallback computation', () {
    test('derives hasNextPage and hasPreviousPage when omitted from JSON', () {
      final page1 = PaginationMeta.fromJson({
        'page': 1,
        'limit': 15,
        'total': 115,
        'totalPages': 8,
      });
      expect(page1.hasNextPage, isTrue);
      expect(page1.hasPreviousPage, isFalse);

      final page4 = PaginationMeta.fromJson({
        'page': 4,
        'limit': 15,
        'total': 115,
        'totalPages': 8,
      });
      expect(page4.hasNextPage, isTrue);
      expect(page4.hasPreviousPage, isTrue);

      final lastPage = PaginationMeta.fromJson({
        'page': 8,
        'limit': 15,
        'total': 115,
        'totalPages': 8,
      });
      expect(lastPage.hasNextPage, isFalse);
      expect(lastPage.hasPreviousPage, isTrue);

      final empty = PaginationMeta.fromJson({
        'page': 1,
        'limit': 15,
        'total': 0,
        'totalPages': 0,
      });
      expect(empty.hasNextPage, isFalse);
      expect(empty.hasPreviousPage, isFalse);
    });
  });

  group('ProfileNotifier Matrimony pagination & race protection', () {
    test('loads pages 1 and 2 via goToPage and sends all Matrimony filters', () async {
      final capturedParams = <Map<String, dynamic>>[];
      final mockDio = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000/api/v1'));
      mockDio.interceptors.add(InterceptorsWrapper(
        onRequest: (options, handler) {
          capturedParams.add(Map<String, dynamic>.from(options.queryParameters));
          final page = options.queryParameters['page'] ?? 1;
          return handler.resolve(Response(
            requestOptions: options,
            statusCode: 200,
            data: {
              'items': page == 1
                  ? [_mockProfileJson('VNK10001', 'Rajesh', 'MALE')]
                  : [_mockProfileJson('VNK10016', 'Kiran', 'MALE')],
              'meta': {
                'page': page,
                'limit': 15,
                'total': 115,
                'totalPages': 8,
                'hasNextPage': page < 8,
                'hasPreviousPage': page > 1,
              },
            },
          ));
        },
      ));

      final repo = ProfileRepository(ProfileRemoteDataSource(mockDio));
      final notifier = ProfileNotifier(repo);

      await notifier.updateFilters(
        gender: 'MALE',
        district: 'Ahmedabad',
        pargana: '35 Gam Pargana',
        education: 'B.Tech',
        religion: 'Hindu',
        annualIncome: '5 to 10 Lakh',
        motherTongue: 'Gujarati',
        isAbroad: true,
        pwbdCategory: 'VI - Visual Impairment',
        occupationCategory: 'GOVERNMENT',
      );

      expect(notifier.state.profiles.length, 1);
      expect(notifier.state.profiles.first.id, 'VNK10001');
      expect(notifier.state.meta?.total, 115);
      expect(notifier.state.meta?.totalPages, 8);
      expect(notifier.state.meta?.hasNextPage, isTrue);

      final firstQuery = capturedParams.last;
      expect(firstQuery['gender'], 'MALE');
      expect(firstQuery['district'], 'Ahmedabad');
      expect(firstQuery['pargana'], '35 Gam Pargana');
      expect(firstQuery['education'], 'B.Tech');
      expect(firstQuery['religion'], 'Hindu');
      expect(firstQuery['annualIncome'], '5 to 10 Lakh');
      expect(firstQuery['motherTongue'], 'Gujarati');
      expect(firstQuery['isAbroad'], 'true');
      expect(firstQuery['pwbdCategory'], 'VI - Visual Impairment');
      expect(firstQuery['occupationCategory'], 'GOVERNMENT');
      expect(firstQuery['showInMatrimony'], 'true');

      await notifier.goToPage(2);
      expect(notifier.state.profiles.first.id, 'VNK10016');
      expect(notifier.state.meta?.page, 2);
      expect(notifier.state.meta?.hasPreviousPage, isTrue);

      notifier.dispose();
    });

    test('discards stale slower responses when filters change quickly', () async {
      final firstRequestGate = Completer<void>();
      final mockDio = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000/api/v1'));
      mockDio.interceptors.add(InterceptorsWrapper(
        onRequest: (options, handler) async {
          final gender = options.queryParameters['gender'];
          if (gender == 'MALE') {
            // Simulate slow response for Boys request
            await firstRequestGate.future;
            return handler.resolve(Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'items': [_mockProfileJson('VNK_BOY', 'Rohit', 'MALE')],
                'meta': {'page': 1, 'limit': 15, 'total': 115, 'totalPages': 8},
              },
            ));
          }
          // Fast response for Girls request
          return handler.resolve(Response(
            requestOptions: options,
            statusCode: 200,
            data: {
              'items': [_mockProfileJson('VNK_GIRL', 'Pooja', 'FEMALE')],
              'meta': {'page': 1, 'limit': 15, 'total': 17, 'totalPages': 2},
            },
          ));
        },
      ));

      final repo = ProfileRepository(ProfileRemoteDataSource(mockDio));
      final notifier = ProfileNotifier(repo);

      final slowBoyFuture = notifier.updateFilters(gender: 'MALE');
      await notifier.updateFilters(gender: 'FEMALE');

      // Now let the slower Boy response arrive AFTER Girl already finished
      firstRequestGate.complete();
      await slowBoyFuture;

      expect(notifier.state.profiles.first.id, 'VNK_GIRL');
      expect(notifier.state.meta?.total, 17);

      notifier.dispose();
    });
  });
}
