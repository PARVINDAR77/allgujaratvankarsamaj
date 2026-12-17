import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:application/core/network/api_client.dart';
import 'package:application/shared/widgets/report_safety_dialog.dart';

class _StubAdapter implements HttpClientAdapter {
  final List<RequestOptions> captured = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    captured.add(options);
    if (options.method == 'POST' && options.path.endsWith('/reports')) {
      return ResponseBody.fromString(
        '{"id":"rep12345-abcd","status":"OPEN"}',
        201,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );
    }
    return ResponseBody.fromString(
      '[{"id":"rep12345-abcd","reason":"Child Safety / Underage / CSAE Concern","details":"Test report","status":"OPEN"}]',
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets(
    'In-app Feedback & Child Safety dialog submits to POST /reports without leaving the app',
    (tester) async {
      final adapter = _StubAdapter();
      final dio = Dio(BaseOptions(baseUrl: 'https://example.com/api/v1'))
        ..httpClientAdapter = adapter;

      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiClientProvider.overrideWithValue(dio)],
          child: MaterialApp(
            home: Scaffold(
              body: Consumer(
                builder: (context, ref, _) => ElevatedButton(
                  onPressed: () => showInAppFeedbackSafetyDialog(
                    context: context,
                    ref: ref,
                  ),
                  child: const Text('Open Feedback'),
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Feedback'));
      await tester.pumpAndSettle();

      expect(find.text('Feedback & Child Safety Report'), findsOneWidget);
      expect(find.textContaining('Child Safety / Underage / CSAE Concern'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'Testing in-app child safety feedback');
      await tester.tap(find.text('રિપોર્ટ મોકલો (Submit)'));
      await tester.pumpAndSettle();

      expect(adapter.captured.length, 1);
      expect(adapter.captured.first.path, '/reports');
      expect(adapter.captured.first.data['targetProfileId'], 'CHILD_SAFETY_FEEDBACK');
      expect(adapter.captured.first.data['details'], 'Testing in-app child safety feedback');

      expect(find.text('Report Submitted (In-App)'), findsOneWidget);
      expect(find.textContaining('Reference ID: #REP12345'), findsOneWidget);
    },
  );
}
