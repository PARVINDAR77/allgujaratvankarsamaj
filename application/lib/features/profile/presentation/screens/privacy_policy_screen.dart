import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/theme/app_colors.dart';
import '../../../../shared/widgets/report_safety_dialog.dart';

class PrivacyPolicyScreen extends ConsumerWidget {
  const PrivacyPolicyScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        title: const Text(
          'Privacy & Child Safety Policy',
          style: TextStyle(color: AppColors.secondary, fontWeight: FontWeight.bold),
        ),
        iconTheme: const IconThemeData(color: AppColors.secondary),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Privacy Policy & Child Safety Standards',
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.bold,
                  color: AppColors.secondary,
                ),
              ),
              const SizedBox(height: 16),
              const _PolicySection(
                title: '1. Information Collection',
                content:
                    'We collect personal information such as your name, email address, phone number, and profile details when you register and use the matrimonial services. This information is required to provide accurate matchmaking services.',
              ),
              const _PolicySection(
                title: '2. Use of Data',
                content:
                    'Your data is strictly used for matrimonial purposes within the community. We do not sell your personal information to third parties. Your profile visibility is controlled by the privacy settings you choose.',
              ),
              const _PolicySection(
                title: '3. Data Security',
                content:
                    'We implement reasonable security measures to protect your personal information from unauthorized access, alteration, or disclosure. However, no internet-based service is completely secure.',
              ),
              const _PolicySection(
                title: '4. User Responsibilities',
                content:
                    'You are responsible for maintaining the confidentiality of your login credentials. You must ensure that the information you provide on your profile is accurate, truthful, and not misleading.',
              ),
              const _PolicySection(
                title: '5. Account Deletion',
                content:
                    'You have the right to request the deletion of your account and personal data at any time from My Profile or at https://allgujaratvankarsamaj.com/delete-account.',
              ),
              const _PolicySection(
                title: '6. Child Safety Standards & CSAE Policy',
                content:
                    'All Gujarat Vankar Samaj (developed by Emperor Smart Solutions) strictly prohibits Child Sexual Abuse and Exploitation (CSAE) and Child Sexual Abuse Material (CSAM). This platform is strictly for adults (18+). Users can submit feedback or report any child safety, underage, or abuse concern directly inside the app — without leaving the app — using the button below, from the Main Navigation Menu, My Profile, Privacy & Contact Support, any Candidate Profile, or any Chat Room. Published standards: https://allgujaratvankarsamaj.com/child-safety-standards | Point of Contact: emperorsmartsolutions@gmail.com',
              ),
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 20),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFFECACA)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'In-App Child Safety & Feedback Mechanism',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF991B1B),
                      ),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Report underage accounts, CSAE/CSAM concerns, abusive behavior, or send feedback directly inside the app:',
                      style: TextStyle(fontSize: 12.5, color: Color(0xFF7F1D1D), height: 1.4),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: () => showInAppFeedbackSafetyDialog(
                          context: context,
                          ref: ref,
                        ),
                        icon: const Icon(Icons.flag_rounded, size: 18),
                        label: const Text(
                          'Submit Safety Report / Feedback (In-App)',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFB91C1C),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const _PolicySection(
                title: '7. Changes to This Policy',
                content:
                    'We may update this privacy policy from time to time. Any changes will be posted on this page with a revised effective date.',
              ),
              const SizedBox(height: 24),
              const Text(
                'By using this application, you agree to the terms outlined in this Privacy Policy and Child Safety Standards.',
                style: TextStyle(
                  fontSize: 14,
                  fontStyle: FontStyle.italic,
                  color: Colors.black54,
                ),
              ),
              const SizedBox(height: 40),
            ],
          ),
        ),
      ),
    );
  }
}

class _PolicySection extends StatelessWidget {
  final String title;
  final String content;

  const _PolicySection({
    required this.title,
    required this.content,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.bold,
              color: Colors.black87,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            content,
            style: const TextStyle(
              fontSize: 15,
              height: 1.5,
              color: Colors.black54,
            ),
          ),
        ],
      ),
    );
  }
}
