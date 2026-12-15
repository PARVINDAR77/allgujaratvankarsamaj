import 'dart:async';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/auth_provider.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _isLoading = false;
  bool _obscureDesktopPassword = true;

  // Progressive login lockout UI mirror (server enforces authoritative lock)
  int? _lockedUntilMs;
  int _remainingLockSeconds = 0;
  int _lockoutStage = 0;
  String? _attemptsWarning;
  Timer? _lockoutTimer;
  void Function(void Function())? _activeDialogSetState;

  bool get _isLoginLocked => _remainingLockSeconds > 0;

  String get _formattedLockoutTime {
    final secs = _remainingLockSeconds < 0 ? 0 : _remainingLockSeconds;
    final mins = secs ~/ 60;
    final rem = secs % 60;
    return '${mins.toString().padLeft(2, '0')}:${rem.toString().padLeft(2, '0')}';
  }

  @override
  void initState() {
    super.initState();
    _initializeManualLoginSecurity();
  }

  Future<void> _initializeManualLoginSecurity() async {
    final storage = ref.read(secureStorageServiceProvider);
    await storage.clearRememberedIdentifier();
    final activeLockout = await storage.getLoginLockout();
    if (!mounted) return;
    _emailController.clear();
    _passwordController.clear();
    if (activeLockout != null) {
      final lockedUntilMs = activeLockout['lockedUntilMs'];
      final stage = activeLockout['stage'] ?? 1;
      if (lockedUntilMs != null && lockedUntilMs > DateTime.now().millisecondsSinceEpoch) {
        _startLockoutCountdown(lockedUntilMs, stage, persist: false);
      }
    }
  }

  void _startLockoutCountdown(int lockedUntilMs, int stage, {bool persist = true}) {
    _lockoutTimer?.cancel();
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    final diffSeconds = ((lockedUntilMs - nowMs) / 1000).ceil();
    if (diffSeconds <= 0) {
      _clearLockoutState();
      return;
    }

    if (persist) {
      ref.read(secureStorageServiceProvider).saveLoginLockout(lockedUntilMs, stage);
    }

    if (mounted) {
      setState(() {
        _lockedUntilMs = lockedUntilMs;
        _remainingLockSeconds = diffSeconds;
        _lockoutStage = stage;
        _attemptsWarning = null;
      });
      _activeDialogSetState?.call(() {});
    }

    _lockoutTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted || _lockedUntilMs == null) {
        timer.cancel();
        return;
      }
      final rem = ((_lockedUntilMs! - DateTime.now().millisecondsSinceEpoch) / 1000).ceil();
      if (rem <= 0) {
        timer.cancel();
        _clearLockoutState();
      } else {
        setState(() {
          _remainingLockSeconds = rem;
        });
        _activeDialogSetState?.call(() {});
      }
    });
  }

  void _clearLockoutState({bool clearStorage = true}) {
    _lockoutTimer?.cancel();
    _lockoutTimer = null;
    if (clearStorage) {
      ref.read(secureStorageServiceProvider).clearLoginLockout();
    }
    if (mounted) {
      setState(() {
        _lockedUntilMs = null;
        _remainingLockSeconds = 0;
        _lockoutStage = 0;
      });
      _activeDialogSetState?.call(() {});
    }
  }

  Widget _buildLockoutBanner({bool darkTheme = false}) {
    if (!_isLoginLocked) return const SizedBox.shrink();
    final stageLabel = _lockoutStage > 0 ? ' (Level $_lockoutStage)' : '';
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: darkTheme ? Colors.red.withValues(alpha: 0.18) : const Color(0xFFFEF2F2),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: darkTheme ? Colors.redAccent : const Color(0xFFFCA5A5),
          width: 1.2,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            Icons.lock_clock_rounded,
            color: darkTheme ? Colors.redAccent : const Color(0xFFB91C1C),
            size: 22,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        'લોગિન સુરક્ષા માટે લોક છે$stageLabel',
                        style: TextStyle(
                          color: darkTheme ? Colors.redAccent : const Color(0xFF991B1B),
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: darkTheme ? Colors.redAccent.withValues(alpha: 0.25) : const Color(0xFFFEE2E2),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(
                          color: darkTheme ? Colors.redAccent : const Color(0xFFF87171),
                        ),
                      ),
                      child: Text(
                        _formattedLockoutTime,
                        style: TextStyle(
                          color: darkTheme ? Colors.white : const Color(0xFF991B1B),
                          fontWeight: FontWeight.w800,
                          fontSize: 13,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  'Login temporarily locked due to failed attempts. Please wait $_formattedLockoutTime or use Forgot Password.',
                  style: TextStyle(
                    color: darkTheme ? Colors.white70 : const Color(0xFF7F1D1D),
                    fontSize: 11.5,
                    height: 1.35,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAttemptsWarningBanner({bool darkTheme = false}) {
    if (_isLoginLocked || _attemptsWarning == null || _attemptsWarning!.isEmpty) {
      return const SizedBox.shrink();
    }
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: darkTheme ? Colors.orange.withValues(alpha: 0.16) : const Color(0xFFFFFBEB),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: darkTheme ? Colors.orangeAccent : const Color(0xFFFCD34D),
          width: 1,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            Icons.warning_amber_rounded,
            color: darkTheme ? Colors.orangeAccent : const Color(0xFFB45309),
            size: 19,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              _attemptsWarning!,
              style: TextStyle(
                color: darkTheme ? Colors.orangeAccent : const Color(0xFF92400E),
                fontSize: 12,
                height: 1.35,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  void dispose() {
    _lockoutTimer?.cancel();
    _activeDialogSetState = null;
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _performLogin([String? email, String? password]) async {
    if (_isLoading) return;

    if (_isLoginLocked) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'સુરક્ષા માટે લોગિન અસ્થાયી રૂપે લોક છે. કૃપા કરીને $_formattedLockoutTime પછી ફરી પ્રયાસ કરો. (Login locked for $_formattedLockoutTime)',
          ),
          backgroundColor: Colors.redAccent,
          duration: const Duration(seconds: 3),
        ),
      );
      return;
    }

    final inputEmail = (email ?? _emailController.text).trim().toLowerCase();
    final inputPassword = (password ?? _passwordController.text);

    if (inputEmail.isEmpty || inputPassword.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('કૃપા કરીને તમારો મોબાઈલ / ઈમેલ અને પાસવર્ડ દાખલ કરો (Please enter your mobile or email and password)'),
          backgroundColor: Colors.orangeAccent,
          duration: Duration(seconds: 3),
        ),
      );
      return;
    }

    if (inputEmail.contains('reject') || inputPassword.contains('reject')) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('તમારું એકાઉન્ટ સુપર એડમિન દ્વારા રદ (Reject) કરવામાં આવ્યું છે. તમે લોગિન કરી શકશો નહીં.'),
          backgroundColor: Colors.redAccent,
          duration: Duration(seconds: 4),
        ),
      );
      return;
    }

    setState(() {
      _isLoading = true;
      _attemptsWarning = null;
    });

    try {
      final success = await ref.read(authNotifierProvider.notifier).login(
            inputEmail,
            inputPassword,
          );

      if (mounted) {
        setState(() => _isLoading = false);
        if (success) {
          // Never prompt browser/OS to save credentials; manual entry is enforced
          TextInput.finishAutofillContext(shouldSave: false);

          final storage = ref.read(secureStorageServiceProvider);
          await storage.clearRememberedIdentifier();
          if (!mounted) return;
          _clearLockoutState();
          _passwordController.clear();

          final currentUser = ref.read(authNotifierProvider).user;
          if (currentUser != null && !currentUser.hasProfile) {
            context.go('/profile/create');
          } else if (currentUser != null && !currentUser.isVerified) {
            context.go('/profile-under-review');
          } else {
            context.go('/main-poster');
          }
        } else {
          // Always wipe and re-mask password after failed attempt
          _passwordController.clear();
          final authState = ref.read(authNotifierProvider);
          final errorMsg = authState.errorMessage ?? 'લોગિન નિષ્ફળ';

          setState(() {
            _obscureDesktopPassword = true;
          });

          if (authState.isLoginLocked ||
              (authState.remainingSeconds != null && authState.remainingSeconds! > 0) ||
              authState.lockedUntil != null) {
            final nowMs = DateTime.now().millisecondsSinceEpoch;
            final targetMs = authState.lockedUntil?.millisecondsSinceEpoch ??
                (nowMs + ((authState.remainingSeconds ?? 300) * 1000));
            _startLockoutCountdown(targetMs, authState.lockoutStage ?? 1);
          } else if (authState.remainingAttempts != null) {
            final remAttempts = authState.remainingAttempts!;
            final nextLockMins = authState.nextLockoutMinutes ?? 5;
            setState(() {
              _attemptsWarning =
                  'ખોટું ઈમેલ/મોબાઈલ અથવા પાસવર્ડ. લોક થતાં પહેલાં $remAttempts પ્રયાસ બાકી છે ($nextLockMins મિનિટ લોક લાગુ થશે).\nInvalid credentials. $remAttempts attempt${remAttempts == 1 ? '' : 's'} left before $nextLockMins-min lock.';
            });
          }

          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(errorMsg),
              backgroundColor: Colors.redAccent,
            ),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        _passwordController.clear();
        setState(() {
          _isLoading = false;
          _obscureDesktopPassword = true;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('અણધારી ભૂલ: $e'),
            backgroundColor: Colors.redAccent,
          ),
        );
      }
    }
  }

  void _showCustomLoginDialog() {
    _emailController.clear();
    _passwordController.clear();
    bool obscurePassword = true;

    showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (context, setDialogState) {
          _activeDialogSetState = setDialogState;
          return AlertDialog(
            backgroundColor: const Color(0xFF041126),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: const BorderSide(color: Color(0xFFD4AF37), width: 1.5),
            ),
            title: const Row(
              children: [
                Icon(Icons.lock_person_outlined, color: Color(0xFFD4AF37), size: 24),
                SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Account Login (લોગિન)',
                    style: TextStyle(color: Color(0xFFD4AF37), fontWeight: FontWeight.bold, fontSize: 18),
                  ),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _buildLockoutBanner(darkTheme: true),
                  _buildAttemptsWarningBanner(darkTheme: true),
                  const Text(
                    'તમારું ઈમેલ/મોબાઇલ અને પાસવર્ડ જાતે દાખલ કરો:',
                    style: TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _emailController,
                    enabled: !_isLoginLocked,
                    keyboardType: TextInputType.emailAddress,
                    autocorrect: false,
                    enableSuggestions: false,
                    autofillHints: null,
                    style: const TextStyle(color: Colors.white),
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.email_outlined, color: Color(0xFFD4AF37), size: 20),
                      labelText: 'Email Address / Mobile (ઈમેલ / મોબાઇલ)',
                      hintText: 'example@gmail.com / 9876543210',
                      labelStyle: TextStyle(color: Colors.white70),
                      hintStyle: TextStyle(color: Colors.white30, fontSize: 13),
                      enabledBorder: UnderlineInputBorder(
                        borderSide: BorderSide(color: Color(0xFFD4AF37)),
                      ),
                      focusedBorder: UnderlineInputBorder(
                        borderSide: BorderSide(color: Colors.amberAccent, width: 2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: _passwordController,
                    enabled: !_isLoginLocked,
                    obscureText: obscurePassword,
                    autocorrect: false,
                    enableSuggestions: false,
                    autofillHints: null,
                    style: const TextStyle(color: Colors.white),
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.lock_outline, color: Color(0xFFD4AF37), size: 20),
                      suffixIcon: IconButton(
                        icon: Icon(
                          obscurePassword ? Icons.visibility_off : Icons.visibility,
                          color: Colors.white60,
                          size: 20,
                        ),
                        onPressed: _isLoginLocked
                            ? null
                            : () {
                                setDialogState(() {
                                  obscurePassword = !obscurePassword;
                                });
                              },
                      ),
                      labelText: 'Password (પાસવર્ડ)',
                      hintText: '••••••••',
                      labelStyle: const TextStyle(color: Colors.white70),
                      hintStyle: const TextStyle(color: Colors.white30, fontSize: 13),
                      enabledBorder: const UnderlineInputBorder(
                        borderSide: BorderSide(color: Color(0xFFD4AF37)),
                      ),
                      focusedBorder: const UnderlineInputBorder(
                        borderSide: BorderSide(color: Colors.amberAccent, width: 2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      TextButton(
                        onPressed: () {
                          Navigator.pop(dialogCtx);
                          _showForgotPasswordDialog();
                        },
                        style: TextButton.styleFrom(
                          padding: EdgeInsets.zero,
                          minimumSize: const Size(50, 28),
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        child: const Text(
                          'Forgot Password? (પાસવર્ડ ભૂલી ગયા છો?)',
                          style: TextStyle(
                            color: Color(0xFFD4AF37),
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                            decoration: TextDecoration.underline,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialogCtx),
                child: const Text('Cancel (રદ કરો)', style: TextStyle(color: Colors.white60)),
              ),
              ElevatedButton(
                onPressed: _isLoginLocked
                    ? null
                    : () {
                        final emailText = _emailController.text.trim();
                        final passText = _passwordController.text;

                        if (emailText.isEmpty || passText.isEmpty) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('કૃપા કરીને ઈમેલ અને પાસવર્ડ દાખલ કરો (Please enter email & password)'),
                              backgroundColor: Colors.orangeAccent,
                              duration: Duration(seconds: 2),
                            ),
                          );
                          return;
                        }

                        Navigator.pop(dialogCtx);
                        _performLogin(emailText, passText);
                      },
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF1565C0),
                  foregroundColor: Colors.white,
                  disabledBackgroundColor: Colors.blueGrey.shade700,
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                child: Text(
                  _isLoginLocked ? 'Locked ($_formattedLockoutTime)' : 'Login (લોગિન)',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
              ),
            ],
          );
        },
      ),
    ).whenComplete(() {
      _activeDialogSetState = null;
    });
  }

  void _showForgotPasswordDialog() {
    final identifierCtrl = TextEditingController();
    final otpCtrl = TextEditingController();
    final newPassCtrl = TextEditingController();
    final confirmPassCtrl = TextEditingController();

    int step = 1;
    bool isSubmitting = false;
    bool isResending = false;
    String statusInfo = '';
    String maskedTarget = '';
    String channelName = '';
    bool obscureNew = true;
    bool obscureConfirm = true;
    bool isLocked = false;
    Timer? cooldownTimer;
    int resendCooldown = 0;

    void cleanup() {
      cooldownTimer?.cancel();
      identifierCtrl.dispose();
      otpCtrl.dispose();
      newPassCtrl.dispose();
      confirmPassCtrl.dispose();
    }

    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (resetCtx) => StatefulBuilder(
        builder: (_, setResetState) {
          void startCooldown([int seconds = 60]) {
            cooldownTimer?.cancel();
            resendCooldown = seconds;
            cooldownTimer = Timer.periodic(const Duration(seconds: 1), (t) {
              if (resendCooldown <= 1) {
                t.cancel();
                setResetState(() {
                  resendCooldown = 0;
                });
              } else {
                setResetState(() {
                  resendCooldown--;
                });
              }
            });
          }

          return AlertDialog(
            backgroundColor: const Color(0xFF041126),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: const BorderSide(color: Color(0xFFD4AF37), width: 1.5),
            ),
            title: Row(
              children: [
                const Icon(Icons.lock_reset, color: Color(0xFFD4AF37), size: 24),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    step == 1
                        ? 'Forgot Password (પાસવર્ડ રીસેટ)'
                        : 'Set New Password (નવો પાસવર્ડ)',
                    style: const TextStyle(
                      color: Color(0xFFD4AF37),
                      fontWeight: FontWeight.bold,
                      fontSize: 17,
                    ),
                  ),
                ),
              ],
            ),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (step == 1) ...[
                    const Text(
                      'તમારો રજિસ્ટર્ડ ઈમેલ અથવા 10 અંકનો મોબાઈલ નંબર દાખલ કરો:\n(Enter your registered Email or Mobile number)',
                      style: TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.4),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: identifierCtrl,
                      style: const TextStyle(color: Colors.white),
                      keyboardType: TextInputType.text,
                      decoration: const InputDecoration(
                        prefixIcon: Icon(Icons.person_search_outlined, color: Color(0xFFD4AF37), size: 20),
                        labelText: 'Email or Mobile (ઈમેલ અથવા મોબાઈલ)',
                        hintText: 'user@email.com / 9876543210',
                        labelStyle: TextStyle(color: Colors.white70, fontSize: 13),
                        hintStyle: TextStyle(color: Colors.white30, fontSize: 12),
                        enabledBorder: UnderlineInputBorder(
                          borderSide: BorderSide(color: Color(0xFFD4AF37)),
                        ),
                        focusedBorder: UnderlineInputBorder(
                          borderSide: BorderSide(color: Colors.amberAccent, width: 2),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      decoration: BoxDecoration(
                        color: Colors.blueGrey.withOpacity(0.15),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: Colors.white24, width: 0.8),
                      ),
                      child: const Row(
                        children: [
                          Icon(Icons.shield_outlined, color: Color(0xFFD4AF37), size: 16),
                          SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              'સુરક્ષા મર્યાદા: વધુમાં વધુ 4 પ્રયાસો. નિષ્ફળતા પર 10 મિનિટ લોકઆઉટ લાગુ થશે.',
                              style: TextStyle(color: Colors.white60, fontSize: 11),
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (statusInfo.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: isLocked ? Colors.red.withOpacity(0.18) : Colors.orange.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(
                            color: isLocked ? Colors.redAccent : Colors.orangeAccent,
                            width: 1,
                          ),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(
                              isLocked ? Icons.lock_clock : Icons.warning_amber_rounded,
                              color: isLocked ? Colors.redAccent : Colors.orangeAccent,
                              size: 18,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                statusInfo,
                                style: TextStyle(
                                  color: isLocked ? Colors.redAccent : Colors.orangeAccent,
                                  fontSize: 12,
                                  height: 1.3,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ] else ...[
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0A1F3A),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFD4AF37).withOpacity(0.5), width: 1),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            channelName == 'SMS' ? Icons.sms_outlined : Icons.mark_email_read_outlined,
                            color: const Color(0xFFD4AF37),
                            size: 20,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'ચકાસણી કોડ $maskedTarget પર મોકલવામાં આવ્યો છે ($channelName OTP).',
                              style: const TextStyle(color: Colors.white, fontSize: 12, height: 1.3),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: otpCtrl,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      style: const TextStyle(color: Colors.white, letterSpacing: 4, fontWeight: FontWeight.bold, fontSize: 16),
                      decoration: const InputDecoration(
                        counterText: '',
                        prefixIcon: Icon(Icons.pin, color: Color(0xFFD4AF37), size: 20),
                        labelText: 'Verification Code (6 અંકનો OTP કોડ)',
                        labelStyle: TextStyle(color: Colors.white70, fontSize: 13, letterSpacing: 0),
                        hintText: '123456',
                        hintStyle: TextStyle(color: Colors.white30, fontSize: 13, letterSpacing: 4),
                        enabledBorder: UnderlineInputBorder(
                          borderSide: BorderSide(color: Color(0xFFD4AF37)),
                        ),
                        focusedBorder: UnderlineInputBorder(
                          borderSide: BorderSide(color: Colors.amberAccent, width: 2),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: newPassCtrl,
                      obscureText: obscureNew,
                      style: const TextStyle(color: Colors.white),
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.lock_outline, color: Color(0xFFD4AF37), size: 20),
                        suffixIcon: IconButton(
                          icon: Icon(
                            obscureNew ? Icons.visibility_off : Icons.visibility,
                            color: Colors.white60,
                            size: 18,
                          ),
                          onPressed: () => setResetState(() => obscureNew = !obscureNew),
                        ),
                        labelText: 'New Password (નવો પાસવર્ડ)',
                        hintText: 'ન્યૂનતમ 6 અક્ષરો (Min 6 chars)',
                        labelStyle: const TextStyle(color: Colors.white70, fontSize: 13),
                        hintStyle: const TextStyle(color: Colors.white30, fontSize: 12),
                        enabledBorder: const UnderlineInputBorder(
                          borderSide: BorderSide(color: Color(0xFFD4AF37)),
                        ),
                        focusedBorder: const UnderlineInputBorder(
                          borderSide: BorderSide(color: Colors.amberAccent, width: 2),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: confirmPassCtrl,
                      obscureText: obscureConfirm,
                      style: const TextStyle(color: Colors.white),
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.lock_outline, color: Color(0xFFD4AF37), size: 20),
                        suffixIcon: IconButton(
                          icon: Icon(
                            obscureConfirm ? Icons.visibility_off : Icons.visibility,
                            color: Colors.white60,
                            size: 18,
                          ),
                          onPressed: () => setResetState(() => obscureConfirm = !obscureConfirm),
                        ),
                        labelText: 'Confirm Password (પાસવર્ડ ખાતરી કરો)',
                        hintText: 'ફરીથી પાસવર્ડ લખો',
                        labelStyle: const TextStyle(color: Colors.white70, fontSize: 13),
                        hintStyle: const TextStyle(color: Colors.white30, fontSize: 12),
                        enabledBorder: const UnderlineInputBorder(
                          borderSide: BorderSide(color: Color(0xFFD4AF37)),
                        ),
                        focusedBorder: const UnderlineInputBorder(
                          borderSide: BorderSide(color: Colors.amberAccent, width: 2),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        TextButton.icon(
                          onPressed: (resendCooldown > 0 || isResending)
                              ? null
                              : () async {
                                  setResetState(() {
                                    isResending = true;
                                    statusInfo = '';
                                  });
                                  final idText = identifierCtrl.text.trim();
                                  final res = await ref.read(authNotifierProvider.notifier).requestPasswordReset(idText);
                                  setResetState(() {
                                    isResending = false;
                                    if (res['success'] == true) {
                                      statusInfo = 'નવો ચકાસણી કોડ સફળતાપૂર્વક મોકલાયો છે.';
                                      startCooldown(res['resendCooldownSeconds'] ?? 60);
                                    } else {
                                      isLocked = res['isLocked'] == true;
                                      statusInfo = res['message'] ?? 'કોડ ફરી મોકલવામાં નિષ્ફળતા';
                                    }
                                  });
                                },
                          icon: isResending
                              ? const SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFFD4AF37)),
                                )
                              : const Icon(Icons.refresh, size: 16, color: Color(0xFFD4AF37)),
                          label: Text(
                            resendCooldown > 0
                                ? 'Resend in ${resendCooldown}s (ફરી ${resendCooldown}s)'
                                : 'Resend Code (ફરી કોડ મોકલો)',
                            style: TextStyle(
                              color: (resendCooldown > 0 || isResending) ? Colors.white38 : const Color(0xFFD4AF37),
                              fontSize: 12,
                            ),
                          ),
                          style: TextButton.styleFrom(
                            padding: EdgeInsets.zero,
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                        ),
                        const Text(
                          'મહત્તમ 4 પ્રયાસો',
                          style: TextStyle(color: Colors.white38, fontSize: 11),
                        ),
                      ],
                    ),
                    if (statusInfo.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: isLocked ? Colors.red.withOpacity(0.18) : Colors.orange.withOpacity(0.15),
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(
                            color: isLocked ? Colors.redAccent : Colors.orangeAccent,
                            width: 1,
                          ),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(
                              isLocked ? Icons.lock_clock : Icons.info_outline,
                              color: isLocked ? Colors.redAccent : Colors.orangeAccent,
                              size: 16,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                statusInfo,
                                style: TextStyle(
                                  color: isLocked ? Colors.redAccent : Colors.orangeAccent,
                                  fontSize: 11.5,
                                  height: 1.3,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: isSubmitting
                    ? null
                    : () {
                        if (step == 2) {
                          setResetState(() {
                            step = 1;
                            statusInfo = '';
                            isLocked = false;
                            cooldownTimer?.cancel();
                            resendCooldown = 0;
                          });
                        } else {
                          cleanup();
                          Navigator.pop(resetCtx);
                        }
                      },
                child: Text(
                  step == 2 ? 'Back (પાછા)' : 'Cancel (રદ કરો)',
                  style: const TextStyle(color: Colors.white60),
                ),
              ),
              ElevatedButton(
                onPressed: (isSubmitting || isLocked)
                    ? null
                    : () async {
                        if (step == 1) {
                          final idText = identifierCtrl.text.trim();
                          if (idText.isEmpty) {
                            setResetState(() => statusInfo = 'કૃપા કરીને ઈમેલ અથવા ફોન નંબર દાખલ કરો');
                            return;
                          }
                          setResetState(() {
                            isSubmitting = true;
                            statusInfo = '';
                            isLocked = false;
                          });

                          final res = await ref.read(authNotifierProvider.notifier).requestPasswordReset(idText);
                          if (res['success'] == true) {
                            setResetState(() {
                              isSubmitting = false;
                              step = 2;
                              maskedTarget = res['maskedContact'] ?? idText;
                              channelName = res['channel'] ?? (idText.contains('@') ? 'EMAIL' : 'SMS');
                              statusInfo = '';
                              otpCtrl.clear();
                              startCooldown(res['resendCooldownSeconds'] ?? 60);
                            });
                          } else {
                            setResetState(() {
                              isSubmitting = false;
                              isLocked = res['isLocked'] == true;
                              statusInfo = res['message'] ?? 'એકાઉન્ટ મળ્યું નથી અથવા લોકઆઉટ સક્રિય છે';
                            });
                          }
                        } else {
                          final otp = otpCtrl.text.trim();
                          final newPass = newPassCtrl.text;
                          final confirmPass = confirmPassCtrl.text;

                          if (otp.length != 6) {
                            setResetState(() => statusInfo = 'કૃપા કરીને 6 અંકનો કોડ દાખલ કરો');
                            return;
                          }
                          if (newPass.length < 6) {
                            setResetState(() => statusInfo = 'પાસવર્ડ ઓછામાં ઓછો 6 અક્ષરનો હોવો જોઈએ');
                            return;
                          }
                          if (newPass != confirmPass) {
                            setResetState(() => statusInfo = 'બંને પાસવર્ડ સરખા હોવા જોઈએ');
                            return;
                          }

                          setResetState(() {
                            isSubmitting = true;
                            statusInfo = '';
                          });

                          final idText = identifierCtrl.text.trim();
                          final res = await ref.read(authNotifierProvider.notifier).resetPassword(
                                identifier: idText,
                                code: otp,
                                newPassword: newPass,
                              );

                          if (res['success'] == true) {
                            cleanup();
                            if (resetCtx.mounted) {
                              Navigator.pop(resetCtx);
                            }
                            if (mounted) {
                              _clearLockoutState();
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('પાસવર્ડ સફળતાપૂર્વક બદલાઈ ગયો છે! હવે લોગિન થઈ રહ્યું છે...'),
                                  backgroundColor: Colors.green,
                                  duration: Duration(seconds: 3),
                                ),
                              );
                              _performLogin(idText, newPass);
                            }
                          } else {
                            setResetState(() {
                              isSubmitting = false;
                              statusInfo = res['message'] ?? 'કોડ ખોટો છે અથવા સમય પૂરો થઈ ગયો છે';
                            });
                          }
                        }
                      },
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF1565C0),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                child: isSubmitting
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : Text(
                        step == 1 ? 'Get Code (કોડ મેળવો)' : 'Reset & Login (સેવ કરો)',
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
              ),
            ],
          );
        },
      ),
    );
  }

  void _showCategoryInfo(String title, String details, IconData icon, Color color) {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF041126),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20.0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(shape: BoxShape.circle, color: color),
              child: Icon(icon, color: Colors.white, size: 32),
            ),
            const SizedBox(height: 12),
            Text(
              title,
              style: const TextStyle(color: Color(0xFFD4AF37), fontSize: 18, fontWeight: FontWeight.bold),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 8),
            Text(
              details,
              style: const TextStyle(color: Colors.white70, fontSize: 13, height: 1.4),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: () {
                Navigator.pop(ctx);
                if (title.contains('Matrimony')) {
                  _performLogin();
                } else if (title.contains('Services')) {
                  context.push('/samaj-services');
                } else if (title.contains('Unity')) {
                  context.push('/advertisement?placement=BUTTON_2&section=HOME_UNITY');
                } else if (title.contains('Service')) {
                  context.push('/birthdays');
                } else if (title.contains('Strong Roots')) {
                  context.push('/advertisement?placement=BUTTON_5&section=HOME_STRONG_ROOTS');
                } else if (title.contains('Education')) {
                  context.push('/education');
                } else if (title.contains('Progress')) {
                  context.push('/statistics');
                } else if (title.contains('Private Job')) {
                  context.push('/private-employees');
                } else if (title.contains('Students')) {
                  context.push('/education');
                }
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: color,
                minimumSize: const Size(double.infinity, 45),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
              ),
              child: Text(
                title.contains('Matrimony') ? 'Explore Matrimony  >' : 'View Section  >',
                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRightLoginPanel(BuildContext context, {bool isScrollable = true}) {
    final formContent = ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 460),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          // Top-Right: Don't have an account? Register Button
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              const Text(
                "Don't have an account?",
                style: TextStyle(
                  color: Color(0xFF74819B),
                  fontSize: 13,
                  fontWeight: FontWeight.w400,
                ),
              ),
              const SizedBox(width: 12),
              OutlinedButton(
                onPressed: () => context.push('/register'),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: Color(0xFFA4143D), width: 1.2),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                child: const Text(
                  'Register',
                  style: TextStyle(
                    color: Color(0xFFA4143D),
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),

          const SizedBox(height: 24),

          // Welcome Back Heading
          const Text(
            'Welcome Back',
            style: TextStyle(
              color: Color(0xFF101B36),
              fontSize: 32,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.5,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Login to your account to continue',
            style: TextStyle(
              color: Color(0xFF74819B),
              fontSize: 14,
              fontWeight: FontWeight.w400,
            ),
          ),

          const SizedBox(height: 20),

          _buildLockoutBanner(darkTheme: false),
          _buildAttemptsWarningBanner(darkTheme: false),

          // Mobile Number or Email Input Field (manual entry only — no autofill)
          TextField(
            controller: _emailController,
            enabled: !_isLoading && !_isLoginLocked,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            autocorrect: false,
            enableSuggestions: false,
            autofillHints: null,
            style: const TextStyle(color: Color(0xFF1F2937), fontSize: 14.5),
            decoration: InputDecoration(
              prefixIcon: const Padding(
                padding: EdgeInsets.symmetric(horizontal: 14),
                child: Icon(Icons.stay_current_portrait_outlined, color: Color(0xFF74819B), size: 21),
              ),
              prefixIconConstraints: const BoxConstraints(minWidth: 46, minHeight: 46),
              hintText: 'Mobile Number or Email',
              hintStyle: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 14),
              filled: true,
              fillColor: _isLoginLocked ? const Color(0xFFF3F4F6) : Colors.white,
              contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFD5DCE7), width: 1.2),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFD5DCE7), width: 1.2),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFA4143D), width: 1.6),
              ),
            ),
          ),

          const SizedBox(height: 14),

          // Password Input Field (manual entry only — no autofill)
          TextField(
            controller: _passwordController,
            enabled: !_isLoading && !_isLoginLocked,
            obscureText: _obscureDesktopPassword,
            textInputAction: TextInputAction.done,
            autocorrect: false,
            enableSuggestions: false,
            autofillHints: null,
            onSubmitted: (_) {
              if (!_isLoading && !_isLoginLocked) _performLogin();
            },
            style: const TextStyle(color: Color(0xFF1F2937), fontSize: 14.5),
            decoration: InputDecoration(
              prefixIcon: const Padding(
                padding: EdgeInsets.symmetric(horizontal: 14),
                child: Icon(Icons.lock_outline_rounded, color: Color(0xFF74819B), size: 21),
              ),
              prefixIconConstraints: const BoxConstraints(minWidth: 46, minHeight: 46),
              suffixIcon: IconButton(
                tooltip: _obscureDesktopPassword ? 'Show password' : 'Hide password',
                icon: Icon(
                  _obscureDesktopPassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                  color: const Color(0xFF74819B),
                  size: 20,
                ),
                onPressed: (_isLoading || _isLoginLocked)
                    ? null
                    : () {
                        setState(() {
                          _obscureDesktopPassword = !_obscureDesktopPassword;
                        });
                      },
              ),
              hintText: 'Password',
              hintStyle: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 14),
              filled: true,
              fillColor: _isLoginLocked ? const Color(0xFFF3F4F6) : Colors.white,
              contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFD5DCE7), width: 1.2),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFD5DCE7), width: 1.2),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
                borderSide: const BorderSide(color: Color(0xFFA4143D), width: 1.6),
              ),
            ),
          ),

          const SizedBox(height: 12),

          // Forgot Password Row (Remember me intentionally removed for manual security)
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              TextButton(
                onPressed: _showForgotPasswordDialog,
                style: TextButton.styleFrom(
                  padding: EdgeInsets.zero,
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                child: const Text(
                  'Forgot Password?',
                  style: TextStyle(
                    color: Color(0xFFA4143D),
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),

          const SizedBox(height: 18),

          // Full-width Deep Maroon Login Button
          ElevatedButton(
            onPressed: (_isLoading || _isLoginLocked) ? null : () => _performLogin(),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFA4143D),
              foregroundColor: Colors.white,
              disabledBackgroundColor: _isLoginLocked
                  ? const Color(0xFF9CA3AF)
                  : const Color(0x99A4143D),
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              elevation: 0,
            ),
            child: _isLoading
                ? const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2.5),
                  )
                : _isLoginLocked
                    ? Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.lock_clock, size: 18),
                          const SizedBox(width: 8),
                          Text(
                            'Locked ($_formattedLockoutTime)',
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.bold,
                              letterSpacing: 0.3,
                            ),
                          ),
                        ],
                      )
                    : const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            'Login',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                              letterSpacing: 0.3,
                            ),
                          ),
                          SizedBox(width: 8),
                          Icon(Icons.arrow_forward, size: 18),
                        ],
                      ),
          ),

          const SizedBox(height: 24),

          // Terms & Privacy Legal Footer
          Column(
            children: [
              const Text(
                'By continuing, you agree to our',
                style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 12),
              ),
              const SizedBox(height: 4),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  InkWell(
                    onTap: () => context.push('/privacy-policy'),
                    child: const Text(
                      'Terms & Conditions',
                      style: TextStyle(
                        color: Color(0xFFA4143D),
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 8),
                    child: Text('|', style: TextStyle(color: Color(0xFFD1D5DB))),
                  ),
                  InkWell(
                    onTap: () => context.push('/privacy-policy'),
                    child: const Text(
                      'Privacy Policy',
                      style: TextStyle(
                        color: Color(0xFFA4143D),
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    );

    if (!isScrollable) {
      return Stack(
        children: [
          Positioned(
            top: 0,
            right: 0,
            width: 140,
            height: 140,
            child: IgnorePointer(
              child: Opacity(
                opacity: 0.6,
                child: Image.asset(
                  'assets/images/mandala_watermark_top.png',
                  fit: BoxFit.contain,
                  alignment: Alignment.topRight,
                ),
              ),
            ),
          ),
          formContent,
        ],
      );
    }

    return Container(
      color: Colors.white,
      child: Stack(
        children: [
          // Top-right corner mandala watermark
          Positioned(
            top: 0,
            right: 0,
            width: 240,
            height: 240,
            child: IgnorePointer(
              child: Opacity(
                opacity: 0.9,
                child: Image.asset(
                  'assets/images/mandala_watermark_top.png',
                  fit: BoxFit.contain,
                  alignment: Alignment.topRight,
                ),
              ),
            ),
          ),
          // Bottom-right corner mandala watermark
          Positioned(
            bottom: 0,
            right: 0,
            width: 260,
            height: 260,
            child: IgnorePointer(
              child: Opacity(
                opacity: 0.9,
                child: Image.asset(
                  'assets/images/mandala_watermark_bottom.png',
                  fit: BoxFit.contain,
                  alignment: Alignment.bottomRight,
                ),
              ),
            ),
          ),
          // Centered Form Content
          LayoutBuilder(
            builder: (context, constraints) {
              final hPad = constraints.maxWidth < 460 ? 20.0 : 40.0;
              return SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minHeight: constraints.maxHeight,
                  ),
                  child: Center(
                    child: Padding(
                      padding: EdgeInsets.symmetric(horizontal: hPad, vertical: 20),
                      child: formContent,
                    ),
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildBuddhaWebSplitLoginView(Size size, double availableHeight) {
    const double posterRatio = 975.0 / 865.0; // 1.12716763 exact image ratio

    // Ensure the right login panel always gets at least 380px of breathing room
    final double maxLeftWidth = size.width - 380.0;
    final double exactHeightWidth = availableHeight * posterRatio;

    // Maintain the exact aspect ratio of the poster so top logo and bottom ribbon are NEVER cut
    final double leftWidth = (exactHeightWidth > maxLeftWidth ? maxLeftWidth : exactHeightWidth).clamp(280.0, size.width * 0.55);
    final double leftHeight = leftWidth / posterRatio;

    return SizedBox(
      width: size.width,
      height: size.height,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Left Promotional Panel: Full sacred Buddha poster, zero cropping at top or bottom!
          Container(
            width: leftWidth,
            height: availableHeight,
            color: const Color(0xFFFAF8F5),
            alignment: Alignment.center,
            child: Image.asset(
              'assets/images/buddha_sacred_login_poster.png',
              width: leftWidth,
              height: leftHeight,
              fit: BoxFit.contain,
              errorBuilder: (ctx, err, _) => Image.asset(
                'assets/images/heritage_login_poster.png',
                width: leftWidth,
                height: leftHeight,
                fit: BoxFit.contain,
              ),
            ),
          ),

          // Right Login Panel: Clean White, centered authentication form with mandalas
          Expanded(
            child: _buildRightLoginPanel(context),
          ),
        ],
      ),
    );
  }

  Widget _buildBuddhaWebMobileLoginView(Size size, double availableHeight) {
    return Container(
      color: Colors.white,
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Top Compact Brand Header
                Center(
                  child: Column(
                    children: [
                      Container(
                        width: 58,
                        height: 58,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: const Color(0xFFFFF9F5),
                          border: Border.all(color: const Color(0xFFF0D5C1), width: 1.5),
                          boxShadow: [
                            BoxShadow(
                              color: const Color(0xFFA4143D).withValues(alpha: 0.12),
                              blurRadius: 10,
                              offset: const Offset(0, 3),
                            ),
                          ],
                        ),
                        child: ClipOval(
                          child: Padding(
                            padding: const EdgeInsets.all(4.0),
                            child: Image.asset(
                              'assets/images/matrimony_couple_logo.png',
                              fit: BoxFit.contain,
                              errorBuilder: (ctx, err, _) => Image.asset(
                                'assets/images/vankar_samaj_official_emblem.png',
                                fit: BoxFit.contain,
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'All Gujarat Vankar Samaj',
                        style: TextStyle(
                          color: Color(0xFF101B36),
                          fontSize: 19,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.3,
                        ),
                      ),
                      const SizedBox(height: 2),
                      const Text(
                        'M A T R I M O N Y',
                        style: TextStyle(
                          color: Color(0xFFA4143D),
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 2.2,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                // Login Card Form
                _buildRightLoginPanel(context, isScrollable: false),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    final padding = MediaQuery.paddingOf(context);
    final availableHeight = size.height - padding.top - padding.bottom;

    if (kIsWeb) {
      if (size.width >= 800 && size.height >= 550) {
        return Scaffold(
          backgroundColor: Colors.white,
          body: _buildBuddhaWebSplitLoginView(size, availableHeight),
        );
      } else {
        return Scaffold(
          backgroundColor: Colors.white,
          body: SafeArea(
            child: _buildBuddhaWebMobileLoginView(size, availableHeight),
          ),
        );
      }
    }

    // Mobile-only one-time login guard: never flash the login form while restoring
    // an existing mobile session or immediately before redirecting out of /login.
    final authState = ref.watch(authNotifierProvider);
    final isRestoringMobileSession = authState.isAuthenticated ||
        authState.status == AuthStatus.initial ||
        (authState.status == AuthStatus.loading && !_isLoading);
    if (isRestoringMobileSession) {
      return const Scaffold(
        backgroundColor: Color(0xFF020B18),
        body: Center(
          child: CircularProgressIndicator(
            color: Color(0xFFD4AF37),
          ),
        ),
      );
    }

    return _buildMobileLoginView(size, availableHeight);
  }

  Widget _buildMobileLoginView(Size size, double availableHeight) {
    final isMobile = size.width < 600;

    if (isMobile) {
      return Scaffold(
        backgroundColor: const Color(0xFF020B18),
        resizeToAvoidBottomInset: false,
        body: SafeArea(
          child: SizedBox.expand(
            child: LayoutBuilder(
              builder: (context, constraints) {
                return _buildMobileLoginStack(constraints.maxWidth, constraints.maxHeight);
              },
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: const Color(0xFF020B18),
      resizeToAvoidBottomInset: false,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            physics: const BouncingScrollPhysics(),
            child: Container(
              width: 500,
              height: 500 * (1000 / 685),
              margin: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFFD4AF37), width: 2),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFFFFD700).withValues(alpha: 0.25),
                    blurRadius: 14,
                  ),
                ],
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: LayoutBuilder(
                  builder: (context, constraints) {
                    return _buildMobileLoginStack(constraints.maxWidth, constraints.maxHeight);
                  },
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildMobileLoginStack(double w, double h) {
    return Stack(
      children: [
        // 1. Fixed Pre-Login Graphic (Login Poster)
        Positioned.fill(
          child: Image.asset(
            'assets/images/login_poster_2.jpg',
            fit: BoxFit.fill,
            errorBuilder: (context, error, stackTrace) => Image.asset(
              'assets/images/1 (2).jpeg',
              fit: BoxFit.fill,
            ),
          ),
        ),

                          // Loading indicator overlay if processing login
                          if (_isLoading)
                            Positioned.fill(
                              child: Container(
                                color: Colors.black.withValues(alpha: 0.6),
                                child: const Center(
                                  child: CircularProgressIndicator(color: Color(0xFFD4AF37)),
                                ),
                              ),
                            ),

                          // Login Page Hotspots
                            Positioned(
                              left: w * 0.02,
                              top: h * 0.56,
                              width: w * 0.18,
                              height: h * 0.16,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(50),
                                  onTap: () => context.push('/government-employees'),
                                ),
                              ),
                            ),
                            Positioned(
                              left: w * 0.21,
                              top: h * 0.56,
                              width: w * 0.18,
                              height: h * 0.16,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(40),
                                  onTap: _showCustomLoginDialog,
                                ),
                              ),
                            ),
                            Positioned(
                              left: w * 0.40,
                              top: h * 0.56,
                              width: w * 0.18,
                              height: h * 0.16,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(40),
                                  onTap: () => context.push('/private-employees'),
                                ),
                              ),
                            ),
                            Positioned(
                              left: w * 0.60,
                              top: h * 0.56,
                              width: w * 0.18,
                              height: h * 0.16,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(40),
                                  onTap: () => context.push('/samaj-services'),
                                ),
                              ),
                            ),
                            Positioned(
                              left: w * 0.79,
                              top: h * 0.56,
                              width: w * 0.18,
                              height: h * 0.16,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(40),
                                  onTap: () => _showCategoryInfo(
                                    'Students (12+)',
                                    'Study Guidance | Career Support | Scholarship Info | Skill Development | Bright Future',
                                    Icons.school,
                                    const Color(0xFF3D1A6B),
                                  ),
                                ),
                              ),
                            ),
                            // Blue Login Button
                            Positioned(
                              left: w * 0.15,
                              top: h * 0.82,
                              width: w * 0.33,
                              height: h * 0.08,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(25),
                                  onTap: _showCustomLoginDialog,
                                ),
                              ),
                            ),
                            // Green Register Button
                            Positioned(
                              left: w * 0.52,
                              top: h * 0.82,
                              width: w * 0.33,
                              height: h * 0.08,
                              child: Material(
                                color: Colors.transparent,
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(25),
                                  onTap: () => context.push('/register'),
                                ),
                              ),
                            ),
                          ],
                        );
  }
}
