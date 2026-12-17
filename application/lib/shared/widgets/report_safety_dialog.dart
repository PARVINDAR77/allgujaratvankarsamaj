import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';

/// Convenience entry point for general in-app Feedback & Child Safety (CSAE) reporting.
/// Submits 100% inside the app via POST /api/v1/reports without leaving the app.
Future<void> showInAppFeedbackSafetyDialog({
  required BuildContext context,
  required WidgetRef ref,
}) {
  return showReportSafetyDialog(
    context: context,
    ref: ref,
    targetProfileId: null,
    targetDisplayName: 'App Feedback / Child Safety (All Gujarat Vankar Samaj)',
  );
}

/// Shows a 100% in-app Feedback & Child Safety (CSAE) reporting dialog wired to
/// POST /api/v1/reports and GET /api/v1/reports. Never leaves the app.
/// Required by Google Play's Child Safety Standards policy for dating/social apps.
Future<void> showReportSafetyDialog({
  required BuildContext context,
  required WidgetRef ref,
  String? targetProfileId,
  required String targetDisplayName,
}) async {
  const reasons = <String>[
    'Child Safety / Underage / CSAE Concern (બાળ સુરક્ષા / ૧૮+)',
    'Inappropriate Content or Harassment (અયોગ્ય સામગ્રી / હેરાનગતિ)',
    'Fake or Misleading Profile (નકલી અથવા ખોટી પ્રોફાઇલ)',
    'Spam, Scam or Fraud (સ્પામ / છેતરપિંડી)',
    'General App Feedback / Support (સામાન્ય પ્રતિસાદ / સહાય)',
    'Other Safety Concern (અન્ય સુરક્ષા ફરિયાદ)',
  ];

  final cleanProfileId = targetProfileId?.trim() ?? '';
  final isGeneralFeedback = cleanProfileId.isEmpty;

  String selectedReason = reasons.first;
  final detailsController = TextEditingController();
  bool isSubmitting = false;
  String? inlineError;
  String? submittedReportId;
  bool showHistory = false;
  bool loadingHistory = false;
  List<Map<String, dynamic>> myReports = [];

  Future<void> loadHistory(StateSetter setDialogState) async {
    setDialogState(() {
      loadingHistory = true;
      inlineError = null;
    });
    try {
      final dio = ref.read(apiClientProvider);
      final res = await dio.get('/reports');
      final raw = res.data;
      final list = raw is List
          ? raw
          : (raw is Map && raw['data'] is List ? raw['data'] as List : const []);
      setDialogState(() {
        myReports = list
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        loadingHistory = false;
      });
    } catch (_) {
      setDialogState(() {
        loadingHistory = false;
        inlineError = 'રિપોર્ટ ઇતિહાસ લોડ થઈ શક્યો નથી. (Unable to load submitted reports.)';
      });
    }
  }

  await showDialog<void>(
    context: context,
    barrierDismissible: true,
    builder: (dialogCtx) {
      return StatefulBuilder(
        builder: (ctx, setDialogState) {
          return AlertDialog(
            backgroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            titlePadding: const EdgeInsets.fromLTRB(20, 18, 16, 8),
            contentPadding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
            title: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: submittedReportId != null
                        ? const Color(0xFFDCFCE7)
                        : const Color(0xFFFEE2E2),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(
                    submittedReportId != null
                        ? Icons.check_circle_rounded
                        : Icons.shield_outlined,
                    color: submittedReportId != null
                        ? const Color(0xFF15803D)
                        : const Color(0xFFB91C1C),
                    size: 22,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        submittedReportId != null
                            ? 'Report Submitted (In-App)'
                            : (isGeneralFeedback
                                ? 'Feedback & Child Safety Report'
                                : 'Report / Safety Concern'),
                        style: const TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                      Text(
                        submittedReportId != null
                            ? 'તમારી ફરિયાદ સફળતાપૂર્વક નોંધાઈ ગઈ છે'
                            : 'ફરિયાદ / બાળ સુરક્ષા અને પ્રતિસાદ',
                        style: TextStyle(
                          fontSize: 12,
                          color: submittedReportId != null
                              ? const Color(0xFF15803D)
                              : const Color(0xFFB91C1C),
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: submittedReportId != null
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: const Color(0xFF86EFAC)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Thank you for helping keep All Gujarat Vankar Samaj safe.',
                                style: TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF14532D),
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'Reference ID: #$submittedReportId',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF166534),
                                ),
                              ),
                              const SizedBox(height: 6),
                              const Text(
                                'Your submission has been recorded directly inside the app with status OPEN. Our safety moderation team prioritizes Child Safety / CSAE reports immediately (within 24 hours).',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF166534),
                                  height: 1.4,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextButton.icon(
                          onPressed: () {
                            setDialogState(() {
                              submittedReportId = null;
                              showHistory = true;
                            });
                            loadHistory(setDialogState);
                          },
                          icon: const Icon(Icons.history_rounded, size: 18),
                          label: const Text('View My Submitted Reports (મારી ફરિયાદો જુઓ)'),
                        ),
                      ],
                    )
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Toggle: New Report vs My Submitted Reports
                        Row(
                          children: [
                            Expanded(
                              child: ChoiceChip(
                                label: const Text('New Report / Feedback', style: TextStyle(fontSize: 11.5)),
                                selected: !showHistory,
                                selectedColor: const Color(0xFFFEE2E2),
                                labelStyle: TextStyle(
                                  color: !showHistory ? const Color(0xFFB91C1C) : const Color(0xFF475569),
                                  fontWeight: FontWeight.bold,
                                ),
                                onSelected: (_) => setDialogState(() => showHistory = false),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: ChoiceChip(
                                label: const Text('My Reports', style: TextStyle(fontSize: 11.5)),
                                selected: showHistory,
                                selectedColor: const Color(0xFFDBEAFE),
                                labelStyle: TextStyle(
                                  color: showHistory ? const Color(0xFF1D4ED8) : const Color(0xFF475569),
                                  fontWeight: FontWeight.bold,
                                ),
                                onSelected: (_) {
                                  setDialogState(() => showHistory = true);
                                  loadHistory(setDialogState);
                                },
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        if (showHistory) ...[
                          if (loadingHistory)
                            const Padding(
                              padding: EdgeInsets.symmetric(vertical: 24),
                              child: Center(child: CircularProgressIndicator()),
                            )
                          else if (myReports.isEmpty)
                            const Padding(
                              padding: EdgeInsets.symmetric(vertical: 20),
                              child: Text(
                                'No reports or feedback submitted yet.\nહજી સુધી કોઈ ફરિયાદ નોંધાયેલ નથી.',
                                style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                              ),
                            )
                          else
                            ...myReports.take(10).map(
                              (item) => Container(
                                width: double.infinity,
                                margin: const EdgeInsets.only(bottom: 8),
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFF8FAFC),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: const Color(0xFFE2E8F0)),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Expanded(
                                          child: Text(
                                            item['reason']?.toString() ?? 'Safety Report',
                                            style: const TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.bold,
                                              color: Color(0xFF0F172A),
                                            ),
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: const Color(0xFFFEF3C7),
                                            borderRadius: BorderRadius.circular(6),
                                          ),
                                          child: Text(
                                            item['status']?.toString() ?? 'OPEN',
                                            style: const TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.bold,
                                              color: Color(0xFFB45309),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    if (item['details'] != null &&
                                        item['details'].toString().trim().isNotEmpty) ...[
                                      const SizedBox(height: 4),
                                      Text(
                                        item['details'].toString(),
                                        style: const TextStyle(
                                          fontSize: 11.5,
                                          color: Color(0xFF475569),
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ),
                        ] else ...[
                          Text(
                            isGeneralFeedback
                                ? 'Submit feedback or report any Child Safety (CSAE/CSAM) concern directly inside the app:'
                                : 'Reporting: $targetDisplayName',
                            style: const TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF334155),
                            ),
                          ),
                          const SizedBox(height: 10),
                          const Text(
                            'કારણ પસંદ કરો (Select Category):',
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF0F172A),
                            ),
                          ),
                          const SizedBox(height: 4),
                          ...reasons.map(
                            (r) => RadioListTile<String>(
                              value: r,
                              groupValue: selectedReason,
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              activeColor: const Color(0xFFB91C1C),
                              title: Text(
                                r,
                                style: const TextStyle(fontSize: 12, color: Color(0xFF1E293B)),
                              ),
                              onChanged: isSubmitting
                                  ? null
                                  : (val) {
                                      if (val != null) {
                                        setDialogState(() {
                                          selectedReason = val;
                                          inlineError = null;
                                        });
                                      }
                                    },
                            ),
                          ),
                          const SizedBox(height: 8),
                          TextField(
                            controller: detailsController,
                            maxLines: 3,
                            maxLength: 190,
                            enabled: !isSubmitting,
                            style: const TextStyle(fontSize: 13, color: Color(0xFF0F172A)),
                            decoration: InputDecoration(
                              labelText: 'વધારાની વિગત (Details / Feedback)',
                              hintText: 'Describe your concern or feedback here...',
                              labelStyle: const TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                              hintStyle: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                              filled: true,
                              fillColor: const Color(0xFFF8FAFC),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: const BorderSide(color: Color(0xFFB91C1C), width: 1.4),
                              ),
                            ),
                          ),
                          if (inlineError != null) ...[
                            const SizedBox(height: 6),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFEF2F2),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: const Color(0xFFFCA5A5)),
                              ),
                              child: Text(
                                inlineError!,
                                style: const TextStyle(fontSize: 11.5, color: Color(0xFFB91C1C)),
                              ),
                            ),
                          ],
                          const SizedBox(height: 8),
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFEF2F2),
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: const Color(0xFFFECACA)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  'All Gujarat Vankar Samaj (Emperor Smart Solutions) enforces zero tolerance for CSAE/CSAM and underage accounts. Reports submit directly in-app to our safety team.',
                                  style: TextStyle(fontSize: 11, color: Color(0xFF7F1D1D), height: 1.35),
                                ),
                                const SizedBox(height: 4),
                                GestureDetector(
                                  onTap: () {
                                    Navigator.of(ctx).pop();
                                    if (context.mounted) {
                                      context.push('/privacy-policy');
                                    }
                                  },
                                  child: const Text(
                                    'Read Child Safety Standards (In-App)',
                                    style: TextStyle(
                                      fontSize: 11,
                                      color: Color(0xFF1D4ED8),
                                      fontWeight: FontWeight.w700,
                                      decoration: TextDecoration.underline,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
            ),
            actionsPadding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
            actions: submittedReportId != null || showHistory
                ? [
                    ElevatedButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF1E3A5F),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      child: const Text('બંધ કરો (Done)'),
                    ),
                  ]
                : [
                    TextButton(
                      onPressed: isSubmitting ? null : () => Navigator.of(ctx).pop(),
                      child: const Text('રદ કરો (Cancel)', style: TextStyle(color: Color(0xFF64748B))),
                    ),
                    ElevatedButton.icon(
                      onPressed: isSubmitting
                          ? null
                          : () async {
                              setDialogState(() {
                                isSubmitting = true;
                                inlineError = null;
                              });
                              final details = detailsController.text.trim();
                              final lowerReason = selectedReason.toLowerCase();
                              final isChildSafety =
                                  lowerReason.contains('child safety') ||
                                  lowerReason.contains('csae') ||
                                  lowerReason.contains('underage');
                              final payloadTarget = cleanProfileId.isNotEmpty
                                  ? cleanProfileId
                                  : (isChildSafety
                                      ? 'CHILD_SAFETY_FEEDBACK'
                                      : 'GENERAL_FEEDBACK');

                              try {
                                final dio = ref.read(apiClientProvider);
                                final response = await dio.post(
                                  '/reports',
                                  data: {
                                    'targetProfileId': payloadTarget,
                                    'reason': selectedReason,
                                    if (details.isNotEmpty) 'details': details,
                                  },
                                );
                                final data = response.data;
                                final reportId = (data is Map && data['id'] != null)
                                    ? data['id'].toString().substring(
                                        0,
                                        data['id'].toString().length > 8
                                            ? 8
                                            : data['id'].toString().length,
                                      ).toUpperCase()
                                    : 'RECEIVED';
                                setDialogState(() {
                                  isSubmitting = false;
                                  submittedReportId = reportId;
                                });
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'તમારી ફરિયાદ / પ્રતિસાદ સફળતાપૂર્વક નોંધાઈ ગયો છે. (Report submitted in-app.)',
                                      ),
                                      backgroundColor: Color(0xFF15803D),
                                      duration: Duration(seconds: 4),
                                    ),
                                  );
                                }
                              } on DioException catch (e) {
                                final msg = e.response?.data is Map
                                    ? (e.response?.data['message']?.toString() ?? '')
                                    : '';
                                setDialogState(() {
                                  isSubmitting = false;
                                  inlineError = msg.isNotEmpty
                                      ? msg
                                      : 'કનેક્શન સમસ્યા આવી. કૃપા કરીને થોડીવાર પછી ફરી પ્રયાસ કરો. (Unable to submit right now, please retry.)';
                                });
                              } catch (_) {
                                setDialogState(() {
                                  isSubmitting = false;
                                  inlineError =
                                      'કનેક્શન સમસ્યા આવી. કૃપા કરીને થોડીવાર પછી ફરી પ્રયાસ કરો. (Unable to submit right now, please retry.)';
                                });
                              }
                            },
                      icon: isSubmitting
                          ? const SizedBox(
                              width: 14,
                              height: 14,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Icon(Icons.send_rounded, size: 16),
                      label: const Text('રિપોર્ટ મોકલો (Submit)'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFFB91C1C),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                    ),
                  ],
          );
        },
      );
    },
  );
  detailsController.dispose();
}
