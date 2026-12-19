import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import '../../../../shared/models/chat_models.dart';
import '../../../../shared/widgets/report_safety_dialog.dart';
import '../../../match/providers/match_provider.dart';
import '../../providers/chat_provider.dart';
import '../widgets/chat_media_bubble.dart';

class ChatRoomScreen extends ConsumerStatefulWidget {
  final String conversationId;
  final String? partnerName;
  final String? partnerPhotoUrl;
  final String? partnerGender;

  const ChatRoomScreen({
    super.key,
    required this.conversationId,
    this.partnerName,
    this.partnerPhotoUrl,
    this.partnerGender,
  });

  @override
  ConsumerState<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends ConsumerState<ChatRoomScreen> {
  final TextEditingController _textController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  bool _isSending = false;
  bool _isUploading = false;
  final ImagePicker _imagePicker = ImagePicker();

  static const int _maxImageBytes = 10 * 1024 * 1024; // 10 MB
  static const int _maxVideoBytes = 25 * 1024 * 1024; // 25 MB
  static const int _maxPdfBytes = 10 * 1024 * 1024; // 10 MB

  final List<String> _quickTemplates = [
    'નમસ્તે 🙏',
    'કેમ છો? 😊',
    'તમારી પ્રોફાઇલ ગમી 👍',
    'શું આપણે વાતચીત આગળ વધારી શકીએ?',
    'જય શ્રી કૃષ્ણ 🌸',
  ];

  @override
  void dispose() {
    _textController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? Colors.red.shade700 : null,
      ),
    );
  }

  String _mimeFor(String fileName, ChatMediaType type) {
    final ext = fileName.split('.').last.toLowerCase();
    switch (ext) {
      case 'png':
        return 'image/png';
      case 'gif':
        return 'image/gif';
      case 'webp':
        return 'image/webp';
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg';
      case 'mp4':
      case 'm4v':
        return 'video/mp4';
      case 'mov':
        return 'video/quicktime';
      case 'webm':
        return 'video/webm';
      case 'pdf':
        return 'application/pdf';
    }
    switch (type) {
      case ChatMediaType.image:
        return 'image/jpeg';
      case ChatMediaType.video:
        return 'video/mp4';
      case ChatMediaType.pdf:
        return 'application/pdf';
    }
  }

  /// Ensures the uploaded file name carries an extension the server accepts.
  String _normalizeFileName(String name, ChatMediaType type) {
    final allowed = {
      ChatMediaType.image: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
      ChatMediaType.video: ['mp4', 'm4v', 'mov', 'webm'],
      ChatMediaType.pdf: ['pdf'],
    }[type]!;
    final hasExt = name.contains('.');
    final ext = hasExt ? name.split('.').last.toLowerCase() : '';
    if (allowed.contains(ext)) return name;
    final fallback = {
      ChatMediaType.image: 'jpg',
      ChatMediaType.video: 'mp4',
      ChatMediaType.pdf: 'pdf',
    }[type]!;
    return '${hasExt ? name.substring(0, name.lastIndexOf('.')) : name}.$fallback';
  }

  Future<void> _uploadAndSend({
    required Uint8List bytes,
    required String fileName,
    required ChatMediaType type,
  }) async {
    final maxBytes = type == ChatMediaType.video
        ? _maxVideoBytes
        : (type == ChatMediaType.pdf ? _maxPdfBytes : _maxImageBytes);
    if (bytes.isEmpty) {
      _showSnack('ફાઈલ ખાલી છે (File is empty)', isError: true);
      return;
    }
    if (bytes.length > maxBytes) {
      _showSnack(
        'ફાઈલ ખૂબ મોટી છે. મહત્તમ ${maxBytes ~/ (1024 * 1024)} MB (File too large, max ${maxBytes ~/ (1024 * 1024)} MB)',
        isError: true,
      );
      return;
    }

    if (!ref.read(chatRoomProvider(widget.conversationId)).isConnectionActive) {
      _showSnack(
        'આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે. વાતચીત અને મેસેજિંગ બંધ કરેલ છે.',
        isError: true,
      );
      return;
    }

    setState(() => _isUploading = true);
    try {
      final safeName = _normalizeFileName(fileName, type);
      final url = await ref.read(chatRepositoryProvider).uploadChatMedia(
            bytes: bytes,
            fileName: safeName,
            mimeType: _mimeFor(safeName, type),
          );
      final sendRes = await ref
          .read(chatRoomProvider(widget.conversationId).notifier)
          .sendMessage(ChatMedia.encode(type, url, safeName));
      if (sendRes.success) {
        _scrollToBottom();
      } else {
        _showSnack(
          sendRes.errorMessage ?? 'સંદેશો મોકલી શકાયો નથી (Could not send message)',
          isError: true,
        );
      }
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _isUploading = false);
    }
  }

  Future<void> _pickImage(ImageSource source) async {
    try {
      final XFile? file = await _imagePicker.pickImage(
        source: source,
        imageQuality: 80,
        maxWidth: 1920,
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      await _uploadAndSend(bytes: bytes, fileName: file.name, type: ChatMediaType.image);
    } catch (e) {
      _showSnack('ફોટો પસંદ કરી શકાયો નથી (Could not pick photo)', isError: true);
    }
  }

  Future<void> _pickVideo() async {
    try {
      final XFile? file = await _imagePicker.pickVideo(
        source: ImageSource.gallery,
        maxDuration: const Duration(minutes: 3),
      );
      if (file == null) return;
      final size = await file.length();
      if (size > _maxVideoBytes) {
        _showSnack('વિડિયો ખૂબ મોટો છે. મહત્તમ 25 MB (Video too large, max 25 MB)', isError: true);
        return;
      }
      final bytes = await file.readAsBytes();
      await _uploadAndSend(bytes: bytes, fileName: file.name, type: ChatMediaType.video);
    } catch (e) {
      _showSnack('વિડિયો પસંદ કરી શકાયો નથી (Could not pick video)', isError: true);
    }
  }

  Future<void> _pickPdf() async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['pdf'],
        withData: true,
      );
      final picked = result?.files.single;
      if (picked == null) return;
      final bytes = picked.bytes;
      if (bytes == null) {
        _showSnack('PDF વાંચી શકાઈ નથી (Could not read PDF)', isError: true);
        return;
      }
      await _uploadAndSend(bytes: bytes, fileName: picked.name, type: ChatMediaType.pdf);
    } catch (e) {
      _showSnack('PDF પસંદ કરી શકાઈ નથી (Could not pick PDF)', isError: true);
    }
  }

  void _showAttachmentSheet(Color primaryColor) {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        Widget option(IconData icon, Color color, String label, VoidCallback onTap) {
          return InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () {
              Navigator.of(sheetContext).pop();
              onTap();
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircleAvatar(
                    radius: 26,
                    backgroundColor: color.withValues(alpha: 0.12),
                    child: Icon(icon, color: color, size: 26),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    label,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12, color: Color(0xFF0F172A), fontWeight: FontWeight.w500),
                  ),
                ],
              ),
            ),
          );
        }

        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: Colors.grey.shade300,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
                const SizedBox(height: 14),
                const Text(
                  'ફાઈલ મોકલો (Send Attachment)',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF0F172A)),
                ),
                const SizedBox(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                  children: [
                    Expanded(
                      child: option(Icons.photo_library_rounded, const Color(0xFF7C3AED), 'ફોટો\nPhoto',
                          () => _pickImage(ImageSource.gallery)),
                    ),
                    Expanded(
                      child: option(Icons.photo_camera_rounded, primaryColor, 'કેમેરા\nCamera',
                          () => _pickImage(ImageSource.camera)),
                    ),
                    Expanded(
                      child: option(Icons.videocam_rounded, const Color(0xFFEA580C), 'વિડિયો\nVideo', _pickVideo),
                    ),
                    Expanded(
                      child: option(Icons.picture_as_pdf_rounded, const Color(0xFFD32F2F), 'PDF\nDocument', _pickPdf),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Photo/PDF max 10 MB • Video max 25 MB',
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Future<void> _handleSend([String? presetText]) async {
    final text = presetText ?? _textController.text;
    if (text.trim().isEmpty || _isSending) return;

    final currentChat = ref.read(chatRoomProvider(widget.conversationId));
    if (!currentChat.isConnectionActive) {
      _showSnack(
        'આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે. વાતચીત અને મેસેજિંગ બંધ કરેલ છે.',
        isError: true,
      );
      return;
    }

    setState(() => _isSending = true);

    final result = await ref
        .read(chatRoomProvider(widget.conversationId).notifier)
        .sendMessage(text);

    if (mounted) {
      setState(() => _isSending = false);
      if (result.success) {
        if (presetText == null) {
          _textController.clear();
        }
        _scrollToBottom();
      } else {
        _showSnack(
          result.errorMessage ?? 'સંદેશો મોકલી શકાયો નથી (Could not send message)',
          isError: true,
        );
      }
    }
  }

  Future<void> _confirmClearChat() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Row(
          children: [
            Icon(Icons.delete_sweep_rounded, color: Colors.orange, size: 26),
            SizedBox(width: 8),
            Text('ચેટ સાફ કરો (Clear Chat)', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
          ],
        ),
        content: const Text(
          'શું તમે આ વાતચીતના તમામ સંદેશા સાફ/ડિલીટ કરવા માંગો છો?\n\nઆ ક્રિયા પછી સંદેશા પાછા લાવી શકાશે નહીં.',
          style: TextStyle(fontSize: 14, height: 1.4, color: Colors.black87),
        ),
        actionsPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('રદ કરો (Cancel)', style: TextStyle(color: Colors.grey, fontWeight: FontWeight.w600)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.orange.shade800,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('સાફ કરો (Clear All)', style: TextStyle(fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );

    if (confirmed == true) {
      final success = await ref
          .read(chatRoomProvider(widget.conversationId).notifier)
          .clearMessages();
      _showSnack(
        success ? 'તમામ સંદેશા સાફ કરી દીધા છે.' : 'સંદેશા સાફ થઈ શક્યા નથી, ફરી પ્રયાસ કરો.',
        isError: !success,
      );
    }
  }

  Future<void> _confirmDeleteConversation(String displayName) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Row(
          children: [
            Icon(Icons.delete_forever_rounded, color: Colors.redAccent, size: 26),
            SizedBox(width: 8),
            Expanded(
              child: Text('વાતચીત ડિલીટ કરો', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
            ),
          ],
        ),
        content: Text(
          'શું તમે "$displayName" સાથેની સંપૂર્ણ વાતચીત ડિલીટ કરવા માંગો છો?\n\nબધા સંદેશા કાયમ માટે ડિલીટ થઈ જશે.',
          style: const TextStyle(fontSize: 14, height: 1.4, color: Colors.black87),
        ),
        actionsPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('રદ કરો (Cancel)', style: TextStyle(color: Colors.grey, fontWeight: FontWeight.w600)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.redAccent,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('ડિલીટ કરો (Delete)', style: TextStyle(fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );

    if (confirmed == true) {
      final success = await ref
          .read(chatRoomProvider(widget.conversationId).notifier)
          .deleteConversation();
      if (mounted) {
        if (success) {
          ref.read(conversationsProvider.notifier).refresh();
          context.pop();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('વાતચીત સફળતાપૂર્વક ડિલીટ થઈ ગઈ છે.'),
              backgroundColor: Colors.green,
            ),
          );
        } else {
          _showSnack('વાતચીત ડિલીટ થઈ શકી નથી, ફરી પ્રયાસ કરો.', isError: true);
        }
      }
    }
  }

  Future<void> _confirmRefuseConnection(String displayName, String? interestId) async {
    if (interestId == null || interestId.isEmpty) {
      _showSnack('આ જોડાણની વિગત મળી નથી.', isError: true);
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Row(
          children: [
            Icon(Icons.person_remove_rounded, color: Colors.redAccent, size: 26),
            SizedBox(width: 8),
            Expanded(
              child: Text('સંબંધ રદ કરો (Refuse)', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
            ),
          ],
        ),
        content: Text(
          'શું તમે "$displayName" સાથેનો સંબંધ રદ કરવા માંગો છો?\n\nઆનાથી વાતચીત અને મેસેજિંગ આપમેળે બંધ થઈ જશે.',
          style: const TextStyle(fontSize: 14, height: 1.4, color: Colors.black87),
        ),
        actionsPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('ના (No)'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: ElevatedButton.styleFrom(backgroundColor: Colors.redAccent),
            child: const Text('સંબંધ રદ કરો', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );

    if (confirmed == true) {
      final partnerId = ref.read(chatRoomProvider(widget.conversationId)).partnerProfile?['id']?.toString();
      final success = await ref.read(matchProvider.notifier).refuseConnection(interestId);
      if (mounted) {
        if (success) {
          ref.read(chatRoomProvider(widget.conversationId).notifier).markConnectionInactive();
          ref.read(chatRoomProvider(widget.conversationId).notifier).loadMessages(silent: true);
          ref.invalidate(conversationsProvider);
          if (partnerId != null && partnerId.isNotEmpty) {
            ref.invalidate(connectionStatusProvider(partnerId));
          }
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('કનેક્શન રદ કરવામાં આવ્યું છે. વાતચીત અને મેસેજિંગ આપમેળે બંધ થઈ ગયા છે.'),
              backgroundColor: Colors.redAccent,
            ),
          );
        } else {
          _showSnack('સંબંધ રદ થઈ શક્યો નથી, ફરી પ્રયાસ કરો.', isError: true);
        }
      }
    }
  }

  void _showMessageOptions(ChatMessageModel msg, bool isMe) {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 40,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 12),
                  decoration: BoxDecoration(
                    color: Colors.grey.shade300,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
                if (msg.media == null)
                  ListTile(
                    leading: const Icon(Icons.copy_rounded, color: Color(0xFF0056D2)),
                    title: const Text('ટેક્સ્ટ કોપી કરો (Copy Text)', style: TextStyle(fontWeight: FontWeight.w600)),
                    onTap: () {
                      Navigator.of(sheetContext).pop();
                      Clipboard.setData(ClipboardData(text: msg.content));
                      _showSnack('ટેક્સ્ટ કોપી થઈ ગયો છે.');
                    },
                  ),
                ListTile(
                  leading: const Icon(Icons.delete_outline_rounded, color: Colors.redAccent),
                  title: const Text('સંદેશો ડિલીટ કરો (Delete Message)', style: TextStyle(color: Colors.redAccent, fontWeight: FontWeight.bold)),
                  onTap: () async {
                    Navigator.of(sheetContext).pop();
                    final success = await ref
                        .read(chatRoomProvider(widget.conversationId).notifier)
                        .deleteMessage(msg.id);
                    _showSnack(
                      success ? 'સંદેશો ડિલીટ કરી દીધો છે.' : 'સંદેશો ડિલીટ થઈ શક્યો નથી.',
                      isError: !success,
                    );
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final chatState = ref.watch(chatRoomProvider(widget.conversationId));

    // Partner info from state or route parameters
    final partnerProfile = chatState.partnerProfile;
    final displayName = partnerProfile?['firstName'] != null
        ? '${partnerProfile!['firstName']} ${partnerProfile['lastName'] ?? ''}'.trim()
        : (widget.partnerName ?? 'Candidate Chat');
    final displayPhoto = partnerProfile?['photoUrl']?.toString() ?? widget.partnerPhotoUrl;
    final isGirl = (partnerProfile?['gender']?.toString().toUpperCase().contains('FEMALE') ?? false) ||
        (widget.partnerGender?.toUpperCase().contains('FEMALE') ?? false) ||
        displayName.toUpperCase().contains('BEN');

    final primaryColor = isGirl ? const Color(0xFFC2185B) : const Color(0xFF0056D2);
    final lightColor = isGirl ? const Color(0xFFFCE4EC) : const Color(0xFFE3F2FD);

    // Scroll bottom whenever messages change or a newer message arrives
    ref.listen(chatRoomProvider(widget.conversationId), (previous, next) {
      final prevLastId = previous != null && previous.messages.isNotEmpty ? previous.messages.last.id : null;
      final nextLastId = next.messages.isNotEmpty ? next.messages.last.id : null;
      if (prevLastId != nextLastId || previous?.messages.length != next.messages.length) {
        _scrollToBottom();
      }
    });

    return Scaffold(
      backgroundColor: const Color(0xFFF5F7FB),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 1,
        titleSpacing: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, color: Colors.black87, size: 20),
          onPressed: () => context.pop(),
        ),
        title: Row(
          children: [
            CircleAvatar(
              radius: 19,
              backgroundColor: lightColor,
              backgroundImage: displayPhoto != null ? NetworkImage(displayPhoto) : null,
              child: displayPhoto == null
                  ? Icon(isGirl ? Icons.face_3_rounded : Icons.face_rounded, size: 22, color: primaryColor)
                  : null,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    displayName,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.bold,
                      color: Colors.black87,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  Row(
                    children: [
                      Container(
                        width: 7,
                        height: 7,
                        decoration: BoxDecoration(
                          color: chatState.isConnectionActive ? Colors.green : Colors.redAccent,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Text(
                        chatState.isConnectionActive
                            ? 'જોડાયેલ • સક્રિય (Connected)'
                            : 'કનેક્શન રદ (Disconnected)',
                        style: TextStyle(
                          fontSize: 11,
                          color: chatState.isConnectionActive ? Colors.grey.shade600 : Colors.red.shade700,
                          fontWeight: chatState.isConnectionActive ? FontWeight.normal : FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded, color: Colors.black54),
            tooltip: 'રિફ્રેશ કરો (Refresh Messages)',
            onPressed: () {
              ref.read(chatRoomProvider(widget.conversationId).notifier).loadMessages();
            },
          ),
          PopupMenuButton<String>(
            icon: const Icon(Icons.more_vert_rounded, color: Colors.black87),
            tooltip: 'વિકલ્પો (Options)',
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            onSelected: (value) {
              switch (value) {
                case 'refresh':
                  ref.read(chatRoomProvider(widget.conversationId).notifier).loadMessages();
                  break;
                case 'clear':
                  _confirmClearChat();
                  break;
                case 'delete':
                  _confirmDeleteConversation(displayName);
                  break;
                case 'refuse':
                  _confirmRefuseConnection(displayName, chatState.interestId);
                  break;
                case 'report':
                  showReportSafetyDialog(
                    context: context,
                    ref: ref,
                    targetProfileId: partnerProfile?['id']?.toString(),
                    targetDisplayName: displayName,
                  );
                  break;
              }
            },
            itemBuilder: (context) => [
              const PopupMenuItem(
                value: 'report',
                child: Row(
                  children: [
                    Icon(Icons.flag_rounded, size: 20, color: Color(0xFFB91C1C)),
                    SizedBox(width: 10),
                    Text(
                      'ફરિયાદ / સુરક્ષા રિપોર્ટ (Report / CSAE)',
                      style: TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.bold),
                    ),
                  ],
                ),
              ),
              if (chatState.isConnectionActive && chatState.interestId != null)
                const PopupMenuItem(
                  value: 'refuse',
                  child: Row(
                    children: [
                      Icon(Icons.person_remove_rounded, size: 20, color: Colors.redAccent),
                      SizedBox(width: 10),
                      Text('કનેક્શન દૂર કરો (Remove)', style: TextStyle(color: Colors.redAccent, fontWeight: FontWeight.bold)),
                    ],
                  ),
                ),
              const PopupMenuItem(
                value: 'clear',
                child: Row(
                  children: [
                    Icon(Icons.delete_sweep_rounded, size: 20, color: Colors.orange),
                    SizedBox(width: 10),
                    Text('ચેટ સાફ કરો (Clear Chat)'),
                  ],
                ),
              ),
              const PopupMenuItem(
                value: 'delete',
                child: Row(
                  children: [
                    Icon(Icons.delete_forever_rounded, size: 20, color: Colors.redAccent),
                    SizedBox(width: 10),
                    Text('વાતચીત ડિલીટ કરો (Delete)', style: TextStyle(color: Colors.redAccent, fontWeight: FontWeight.bold)),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            // 1-Hour Auto-Disappearing Messages & Privacy Notice Banner
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: Colors.amber.shade50,
                border: Border(bottom: BorderSide(color: Colors.amber.shade200, width: 0.8)),
              ),
              child: Row(
                children: [
                  Icon(Icons.auto_delete_outlined, size: 16, color: Colors.amber.shade900),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'ઓટો-ડિલીટ ચેટ: સામેવાળાએ મેસેજ જોયા (Seen) પછી 1 કલાકમાં અને તમામ મેસેજ મહત્તમ 60 દિવસમાં આપમેળે ડિલીટ થઈ જશે. (Deletes 1 hr after seen • Max 60 days)',
                      style: TextStyle(fontSize: 11.5, color: Colors.amber.shade900, fontWeight: FontWeight.w600, height: 1.3),
                    ),
                  ),
                ],
              ),
            ),

            // Message List Area
            Expanded(
              child: chatState.isLoading
                  ? const Center(child: CircularProgressIndicator())
                  : chatState.messages.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(32.0),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(Icons.chat_bubble_outline_rounded, size: 54, color: Colors.grey.shade400),
                                const SizedBox(height: 12),
                                Text(
                                  'હજુ સુધી કોઈ સંદેશો નથી',
                                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.grey.shade700),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  'નીચે આપેલા શુભેચ્છા સંદેશ પર ક્લિક કરીને વાતચીત શરૂ કરો!',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 13, color: Colors.grey.shade600),
                                ),
                              ],
                            ),
                          ),
                        )
                      : ListView.builder(
                          controller: _scrollController,
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          itemCount: chatState.messages.length,
                          itemBuilder: (context, index) {
                            final msg = chatState.messages[index];
                            final isMe = msg.isMe(chatState.myProfileId);
                            final timeStr = DateFormat('hh:mm a').format(msg.createdAt.toLocal());
                            final media = msg.media;

                            return Align(
                              alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
                              child: GestureDetector(
                                onLongPress: () => _showMessageOptions(msg, isMe),
                                child: Container(
                                  margin: const EdgeInsets.symmetric(vertical: 4),
                                  constraints: BoxConstraints(
                                    maxWidth: MediaQuery.of(context).size.width * 0.78,
                                  ),
                                  padding: media != null
                                      ? const EdgeInsets.fromLTRB(6, 6, 6, 6)
                                      : const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                                  decoration: BoxDecoration(
                                    color: isMe ? primaryColor : Colors.white,
                                    borderRadius: BorderRadius.only(
                                      topLeft: const Radius.circular(16),
                                      topRight: const Radius.circular(16),
                                      bottomLeft: Radius.circular(isMe ? 16 : 4),
                                      bottomRight: Radius.circular(isMe ? 4 : 16),
                                    ),
                                    boxShadow: [
                                      BoxShadow(
                                        color: Colors.black.withValues(alpha: 0.04),
                                        blurRadius: 4,
                                        offset: const Offset(0, 2),
                                      ),
                                    ],
                                  ),
                                  child: Column(
                                    crossAxisAlignment:
                                        isMe ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                                    children: [
                                      if (media != null)
                                        ChatMediaBubble(
                                          media: media,
                                          isMe: isMe,
                                          primaryColor: primaryColor,
                                        )
                                      else
                                        Text(
                                          msg.content,
                                          style: TextStyle(
                                            color: isMe ? Colors.white : Colors.black87,
                                            fontSize: 14.5,
                                            height: 1.3,
                                          ),
                                        ),
                                      const SizedBox(height: 3),
                                      Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Text(
                                            timeStr,
                                            style: TextStyle(
                                              color: isMe ? Colors.white70 : Colors.black45,
                                              fontSize: 10,
                                            ),
                                          ),
                                          if (isMe) ...[
                                            const SizedBox(width: 4),
                                            Icon(
                                              msg.isRead ? Icons.done_all_rounded : Icons.done_rounded,
                                              size: 13,
                                              color: msg.isRead ? Colors.lightBlueAccent : Colors.white70,
                                            ),
                                          ],
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
            ),

            // Connection Cutoff or Messaging Input
            if (!chatState.isConnectionActive)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  border: Border(top: BorderSide(color: Colors.red.shade200)),
                ),
                child: Row(
                  children: [
                    Icon(Icons.block_flipped, color: Colors.red.shade700, size: 22),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે. વાતચીત અને મેસેજિંગ આપમેળે બંધ કરેલ છે.',
                        style: TextStyle(
                          color: Colors.red.shade800,
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              )
            else ...[
              // Quick Preset Greeting Chips
              Container(
                height: 38,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: _quickTemplates.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 8),
                  itemBuilder: (context, index) {
                    final text = _quickTemplates[index];
                    return ActionChip(
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      backgroundColor: Colors.white,
                      side: BorderSide(color: Colors.grey.shade300),
                      label: Text(text, style: const TextStyle(fontSize: 11.5, color: Colors.black87)),
                      onPressed: () => _handleSend(text),
                    );
                  },
                ),
              ),
              const SizedBox(height: 6),

              // Upload progress indicator
              if (_isUploading)
                Container(
                  width: double.infinity,
                  color: lightColor,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2, color: primaryColor),
                      ),
                      const SizedBox(width: 10),
                      Text(
                        'ફાઈલ અપલોડ થઈ રહી છે... (Uploading attachment)',
                        style: TextStyle(fontSize: 12, color: primaryColor, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ),

              // Message Input Bar
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: Colors.white,
                  border: Border(top: BorderSide(color: Colors.grey.shade200)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.only(left: 14, right: 4),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0F2F5),
                          borderRadius: BorderRadius.circular(24),
                          border: Border.all(color: const Color(0xFFCBD5E1)),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: _textController,
                                textCapitalization: TextCapitalization.sentences,
                                minLines: 1,
                                maxLines: 4,
                                style: const TextStyle(
                                  color: Colors.black,
                                  fontSize: 15.0,
                                  fontWeight: FontWeight.w500,
                                  height: 1.3,
                                ),
                                cursorColor: primaryColor,
                                decoration: const InputDecoration(
                                  hintText: 'સંદેશો લખો... (Type a message)',
                                  hintStyle: TextStyle(fontSize: 13.5, color: Color(0xFF64748B)),
                                  border: InputBorder.none,
                                  enabledBorder: InputBorder.none,
                                  focusedBorder: InputBorder.none,
                                  filled: false,
                                  isDense: true,
                                  contentPadding: EdgeInsets.symmetric(vertical: 10),
                                ),
                                onSubmitted: (_) => _handleSend(),
                              ),
                            ),
                            // Attachment Icon: Paperclip for PDF, Photo, Video
                            IconButton(
                              tooltip: 'ફાઈલ અથવા PDF જોડો (Attach PDF or File)',
                              icon: Icon(
                                Icons.attach_file_rounded,
                                color: _isUploading ? Colors.grey : const Color(0xFF475569),
                                size: 22,
                              ),
                              onPressed: _isUploading ? null : () => _showAttachmentSheet(primaryColor),
                              visualDensity: VisualDensity.compact,
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                            ),
                            // Quick Camera/Photo Icon
                            IconButton(
                              tooltip: 'ફોટો મોકલો (Send Photo)',
                              icon: Icon(
                                Icons.camera_alt_rounded,
                                color: _isUploading ? Colors.grey : const Color(0xFF475569),
                                size: 22,
                              ),
                              onPressed: _isUploading ? null : () => _pickImage(ImageSource.gallery),
                              visualDensity: VisualDensity.compact,
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      decoration: BoxDecoration(
                        color: primaryColor,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                            color: primaryColor.withValues(alpha: 0.35),
                            blurRadius: 6,
                            offset: const Offset(0, 2),
                          ),
                        ],
                      ),
                      child: IconButton(
                        icon: _isSending
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                              )
                            : const Icon(Icons.send_rounded, color: Colors.white, size: 20),
                        onPressed: _isSending ? null : () => _handleSend(),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
