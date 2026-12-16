import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/network/api_client.dart';

/// Shows an in-app Report / Child Safety (CSAE) dialog wired to POST /api/v1/reports.
/// Required by Google Play's Child Safety Standards policy for social/dating apps.
Future<void> showReportSafetyDialog({
  required BuildContext context,
  required WidgetRef ref,
  String? targetProfileId,
  required String targetDisplayName,
}) async {
  const reasons = <String>[
    'Child Safety / Underage / CSAE Concern (બાળ સુરક્ષા / ૧૮ વર્ષથી ઓછી ઉંમર)',
    'Inappropriate Content or Harassment (અયોગ્ય સામગ્રી / હેરાનગતિ)',
    'Fake or Misleading Profile (નકલી અથવા ખોટી પ્રોફાઇલ)',
    'Spam, Scam or Fraud (સ્પામ / છેતરપિંડી)',
    'Other Safety Concern (અન્ય સુરક્ષા ફરિયાદ)',
  ];

  String selectedReason = reasons.first;
  final detailsController = TextEditingController();
  bool isSubmitting = false;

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
                    color: const Color(0xFFFEE2E2),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.flag_rounded, color: Color(0xFFB91C1C), size: 22),
                ),
                const SizedBox(width: 10),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Report / Safety Concern',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                      Text(
                        'ફરિયાદ / બાળ સુરક્ષા રિપોર્ટ',
                        style: TextStyle(
                          fontSize: 12,
                          color: Color(0xFFB91C1C),
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Reporting: $targetDisplayName',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF334155),
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'કારણ પસંદ કરો (Select Reason):',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF0F172A),
                    ),
                  ),
                  const SizedBox(height: 6),
                  ...reasons.map(
                    (r) => RadioListTile<String>(
                      value: r,
                      groupValue: selectedReason,
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      activeColor: const Color(0xFFB91C1C),
                      title: Text(
                        r,
                        style: const TextStyle(fontSize: 12.5, color: Color(0xFF1E293B)),
                      ),
                      onChanged: isSubmitting
                          ? null
                          : (val) {
                              if (val != null) {
                                setDialogState(() => selectedReason = val);
                              }
                            },
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: detailsController,
                    maxLines: 3,
                    enabled: !isSubmitting,
                    style: const TextStyle(fontSize: 13, color: Color(0xFF0F172A)),
                    decoration: InputDecoration(
                      labelText: 'વધારાની વિગત (Optional Details)',
                      hintText: 'કૃપા કરીને સુરક્ષા સમસ્યાની વિગત લખો...',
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
                  const SizedBox(height: 10),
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
                          'All Gujarat Vankar Samaj (Emperor Smart Solutions) has zero tolerance for CSAE/CSAM or underage users. Urgent reports are prioritized immediately.',
                          style: TextStyle(fontSize: 11, color: Color(0xFF7F1D1D), height: 1.35),
                        ),
                        const SizedBox(height: 4),
                        GestureDetector(
                          onTap: () async {
                            final uri = Uri.parse(
                              'https://allgujaratvankarsamaj.com/child-safety-standards',
                            );
                            try {
                              await launchUrl(uri, mode: LaunchMode.externalApplication);
                            } catch (_) {}
                          },
                          child: const Text(
                            'Child Safety Standards: allgujaratvankarsamaj.com/child-safety-standards',
                            style: TextStyle(
                              fontSize: 11,
                              color: Color(0xFF1D4ED8),
                              fontWeight: FontWeight.w600,
                              decoration: TextDecoration.underline,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            actionsPadding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
            actions: [
              TextButton(
                onPressed: isSubmitting ? null : () => Navigator.of(ctx).pop(),
                child: const Text('રદ કરો (Cancel)', style: TextStyle(color: Color(0xFF64748B))),
              ),
              ElevatedButton.icon(
                onPressed: isSubmitting
                    ? null
                    : () async {
                        setDialogState(() => isSubmitting = true);
                        final details = detailsController.text.trim();
                        final cleanProfileId = targetProfileId?.trim() ?? '';

                        if (cleanProfileId.isNotEmpty) {
                          try {
                            final dio = ref.read(apiClientProvider);
                            await dio.post(
                              '/reports',
                              data: {
                                'targetProfileId': cleanProfileId,
                                'reason': selectedReason,
                                if (details.isNotEmpty) 'details': details,
                              },
                            );
                            if (ctx.mounted) Navigator.of(ctx).pop();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text(
                                    'તમારી ફરિયાદ સફળતાપૂર્વક નોંધાઈ ગઈ છે. અમારી સુરક્ષા ટીમ તાત્કાલિક તપાસ કરશે. (Report submitted successfully.)',
                                  ),
                                  backgroundColor: Color(0xFF15803D),
                                  duration: Duration(seconds: 4),
                                ),
                              );
                            }
                            return;
                          } on DioException catch (e) {
                            final msg = e.response?.data is Map
                                ? (e.response?.data['message']?.toString() ?? '')
                                : '';
                            if (ctx.mounted) Navigator.of(ctx).pop();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    msg.isNotEmpty
                                        ? msg
                                        : 'ફરિયાદ મોકલવામાં સમસ્યા આવી. કૃપા કરીને emperorsmartsolutions@gmail.com પર ઇમેઇલ કરો.',
                                  ),
                                  backgroundColor: Colors.red.shade700,
                                  duration: const Duration(seconds: 4),
                                ),
                              );
                            }
                            return;
                          } catch (_) {}
                        }

                        // Fallback to direct Child Safety email if no UUID targetProfileId was available
                        final mailUri = Uri(
                          scheme: 'mailto',
                          path: 'emperorsmartsolutions@gmail.com',
                          queryParameters: {
                            'subject': 'Safety / CSAE Report: $targetDisplayName',
                            'body': 'Reason: $selectedReason\nDetails: $details',
                          },
                        );
                        try {
                          await launchUrl(mailUri, mode: LaunchMode.externalApplication);
                        } catch (_) {}
                        if (ctx.mounted) Navigator.of(ctx).pop();
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text(
                                'સુરક્ષા રિપોર્ટ માટે emperorsmartsolutions@gmail.com પર ઇમેઇલ ખોલવામાં આવ્યો છે.',
                              ),
                              backgroundColor: Color(0xFF0056D2),
                            ),
                          );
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
