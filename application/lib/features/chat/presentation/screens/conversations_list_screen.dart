import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../providers/chat_provider.dart';
import '../../../../shared/models/chat_models.dart';

class ConversationsListScreen extends ConsumerWidget {
  const ConversationsListScreen({super.key});

  String _formatConversationTime(DateTime? dt) {
    if (dt == null) return '';
    final local = dt.toLocal();
    final now = DateTime.now();
    final isToday = local.year == now.year && local.month == now.month && local.day == now.day;
    return isToday
        ? DateFormat('hh:mm a').format(local)
        : DateFormat('dd MMM, hh:mm a').format(local);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final conversationsAsync = ref.watch(conversationsProvider);

    return Scaffold(
      backgroundColor: const Color(0xFFF7F9FC),
      appBar: AppBar(
        title: const Text(
          'વાતચીત અને સંદેશા (Messages)',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
        ),
        backgroundColor: Colors.white,
        foregroundColor: Colors.black87,
        elevation: 1,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'રિફ્રેશ કરો (Refresh)',
            onPressed: () => ref.read(conversationsProvider.notifier).refresh(),
          ),
        ],
      ),
      body: conversationsAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.error_outline_rounded, size: 48, color: Colors.redAccent),
              const SizedBox(height: 12),
              Text('ચેટ લોડ થઈ શકી નથી: $err', textAlign: TextAlign.center),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () => ref.read(conversationsProvider.notifier).refresh(),
                child: const Text('ફરી પ્રયાસ કરો (Retry)'),
              ),
            ],
          ),
        ),
        data: (conversations) {
          if (conversations.isEmpty) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(32.0),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0056D2).withValues(alpha: 0.1),
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(
                        Icons.forum_outlined,
                        size: 56,
                        color: Color(0xFF0056D2),
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Text(
                      'હજુ સુધી કોઈ સક્રિય ચેટ નથી',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: Colors.black87),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      'જ્યારે તમે કોઈ ઉમેદવારને કનેક્શન વિનંતી મોકલો અને તેઓ સ્વીકારે, અથવા કોઈની વિનંતી તમે સ્વીકારો, ત્યારે તમે અહીં તેમની સાથે સીધી વાતચીત કરી શકશો.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13.5, color: Colors.grey.shade600, height: 1.4),
                    ),
                    const SizedBox(height: 24),
                    ElevatedButton.icon(
                      onPressed: () => context.push('/search-results'),
                      icon: const Icon(Icons.search_rounded),
                      label: const Text('ઉમેદવારો શોધો (Browse Candidates)'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0056D2),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }

          return Column(
            children: [
              Container(
                width: double.infinity,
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
                        'ઓટો-ડિલીટ ચેટ: મેસેજ જોયા (Seen) પછી 1 કલાકમાં અને તમામ મેસેજ મહત્તમ 60 દિવસમાં આપમેળે ડિલીટ થશે. (1 hr after seen • Max 60 days)',
                        style: TextStyle(fontSize: 11.5, color: Colors.amber.shade900, fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: RefreshIndicator(
                  onRefresh: () => ref.read(conversationsProvider.notifier).refresh(),
                  child: ListView.separated(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    itemCount: conversations.length,
                    separatorBuilder: (_, __) => Divider(height: 1, indent: 80, color: Colors.grey.shade200),
                    itemBuilder: (context, index) {
                      final conv = conversations[index];
                      final isGirl = conv.isFemale;
                      final primaryColor = isGirl ? const Color(0xFFC2185B) : const Color(0xFF0056D2);
                      final lightColor = isGirl ? const Color(0xFFFCE4EC) : const Color(0xFFE3F2FD);

                      final timeStr = _formatConversationTime(conv.lastMessageAt);

                return ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                  tileColor: conv.unreadCount > 0 ? primaryColor.withValues(alpha: 0.04) : Colors.white,
                  onTap: () {
                    context.push(
                      '/chat/${conv.id}',
                      extra: {
                        'partnerName': conv.partnerName,
                        'partnerPhotoUrl': conv.partnerPhotoUrl,
                        'partnerGender': conv.partnerGender,
                      },
                    );
                  },
                  leading: Stack(
                    children: [
                      Container(
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: isGirl ? const Color(0xFFF48FB1) : const Color(0xFF90CAF9),
                            width: 2,
                          ),
                        ),
                        child: CircleAvatar(
                          radius: 26,
                          backgroundColor: lightColor,
                          backgroundImage: conv.partnerPhotoUrl != null ? NetworkImage(conv.partnerPhotoUrl!) : null,
                          child: conv.partnerPhotoUrl == null
                              ? Icon(isGirl ? Icons.face_3_rounded : Icons.face_rounded, size: 28, color: primaryColor)
                              : null,
                        ),
                      ),
                      if (conv.unreadCount > 0)
                        Positioned(
                          right: 0,
                          top: 0,
                          child: Container(
                            padding: const EdgeInsets.all(5),
                            decoration: const BoxDecoration(
                              color: Colors.redAccent,
                              shape: BoxShape.circle,
                            ),
                            child: Text(
                              '${conv.unreadCount}',
                              style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold),
                            ),
                          ),
                        ),
                    ],
                  ),
                  title: Row(
                    children: [
                      Expanded(
                        child: Text(
                          conv.partnerName,
                          style: TextStyle(
                            fontSize: 15.5,
                            fontWeight: conv.unreadCount > 0 ? FontWeight.bold : FontWeight.w600,
                            color: Colors.black87,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (timeStr.isNotEmpty)
                        Text(
                          timeStr,
                          style: TextStyle(
                            fontSize: 11,
                            color: conv.unreadCount > 0 ? primaryColor : Colors.grey.shade500,
                            fontWeight: conv.unreadCount > 0 ? FontWeight.bold : FontWeight.normal,
                          ),
                        ),
                    ],
                  ),
                  subtitle: Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (!conv.isConnectionActive)
                          Container(
                            margin: const EdgeInsets.only(bottom: 3),
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFEF2F2),
                              borderRadius: BorderRadius.circular(5),
                              border: Border.all(color: Colors.red.shade200),
                            ),
                            child: Text(
                              'કનેક્શન રદ • મેસેજ બંધ (Disconnected)',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: Colors.red.shade700,
                              ),
                            ),
                          ),
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                conv.lastMessage != null
                                    ? ChatMedia.previewText(conv.lastMessage)
                                    : (conv.isConnectionActive
                                        ? 'વાતચીત શરૂ કરો • જોયા પછી 1 કલાકમાં અને મહત્તમ 60 દિવસમાં ઓટો-ડિલીટ'
                                        : 'કનેક્શન રદ કરવામાં આવ્યું છે.'),
                                style: TextStyle(
                                  fontSize: 13,
                                  color: !conv.isConnectionActive
                                      ? Colors.grey.shade500
                                      : (conv.unreadCount > 0 ? Colors.black87 : Colors.grey.shade600),
                                  fontWeight: conv.unreadCount > 0 ? FontWeight.w600 : FontWeight.normal,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        icon: const Icon(Icons.delete_outline_rounded, size: 20, color: Colors.grey),
                        tooltip: 'ચેટ ડિલીટ કરો (Delete Chat)',
                        onPressed: () => _confirmDeleteConversation(context, ref, conv),
                      ),
                      const Icon(Icons.arrow_forward_ios_rounded, size: 14, color: Colors.grey),
                    ],
                  ),
                );
                    },
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _confirmDeleteConversation(
    BuildContext context,
    WidgetRef ref,
    ChatConversationModel conv,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Row(
          children: [
            const Icon(Icons.delete_forever_rounded, color: Colors.redAccent, size: 26),
            const SizedBox(width: 8),
            const Expanded(
              child: Text(
                'વાતચીત ડિલીટ કરો',
                style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
        content: Text(
          'શું તમે "${conv.partnerName}" સાથેની તમામ વાતચીત અને સંદેશા ડિલીટ કરવા માંગો છો?\n\nઆ ક્રિયા પૂર્વવત્ થઈ શકશે નહીં.',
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
      final success = await ref.read(conversationsProvider.notifier).deleteConversation(conv.id);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              success
                  ? 'વાતચીત સફળતાપૂર્વક ડિલીટ થઈ ગઈ છે.'
                  : 'વાતચીત ડિલીટ થઈ શકી નથી, ફરી પ્રયાસ કરો.',
            ),
            backgroundColor: success ? Colors.green.shade700 : Colors.redAccent,
          ),
        );
      }
    }
  }
}
