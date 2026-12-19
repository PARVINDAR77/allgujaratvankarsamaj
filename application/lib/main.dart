import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/router/app_router.dart';
import 'app/theme/app_colors.dart';
import 'core/storage/secure_storage_service.dart';
import 'features/auth/providers/auth_provider.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // One-time login persistence is enabled ONLY on mobile (!kIsWeb), NOT on web.
  AuthState? initialMobileAuthState;
  if (!kIsWeb) {
    initialMobileAuthState = await AuthNotifier.hydrateMobileInitialState(
      SecureStorageService(),
    );
  }

  runApp(
    ProviderScope(
      overrides: [
        if (initialMobileAuthState != null)
          initialAuthStateProvider.overrideWithValue(initialMobileAuthState),
      ],
      child: const VankarMatrimonyApp(),
    ),
  );
}

class VankarMatrimonyApp extends ConsumerStatefulWidget {
  const VankarMatrimonyApp({super.key});

  @override
  ConsumerState<VankarMatrimonyApp> createState() => _VankarMatrimonyAppState();
}

class _VankarMatrimonyAppState extends ConsumerState<VankarMatrimonyApp>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    if (!kIsWeb) {
      WidgetsBinding.instance.addObserver(this);
    }
  }

  @override
  void dispose() {
    if (!kIsWeb) {
      WidgetsBinding.instance.removeObserver(this);
    }
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!kIsWeb && state == AppLifecycleState.resumed) {
      // Silently renew rolling mobile session token on resume (strictly mobile-only)
      ref.read(authNotifierProvider.notifier).onMobileAppResumed();
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(appRouterProvider);

    return MaterialApp.router(
      title: 'Vankar Samaj Matrimony',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        primaryColor: AppColors.primary,
        scaffoldBackgroundColor: AppColors.primary,
        colorScheme: const ColorScheme.dark(
          primary: AppColors.secondary,
          secondary: AppColors.goldLight,
          surface: AppColors.background,
        ),
      ),
      routerConfig: router,
    );
  }
}
