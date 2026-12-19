import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../shared/models/chat_models.dart';
import '../data/chat_repository.dart';

final chatRepositoryProvider = Provider<ChatRepository>((ref) {
  final dio = ref.watch(apiClientProvider);
  return ChatRepository(dio);
});

// Provider to check connection status with a specific candidate
final connectionStatusProvider = FutureProvider.autoDispose.family<ConnectionStatusResponse, String>((ref, targetProfileId) async {
  final repo = ref.watch(chatRepositoryProvider);
  return repo.getConnectionStatus(targetProfileId);
});

// Notifier for listing all user's conversations
class ConversationsNotifier extends StateNotifier<AsyncValue<List<ChatConversationModel>>> {
  final ChatRepository _repo;
  Timer? _pollingTimer;

  ConversationsNotifier(this._repo) : super(const AsyncValue.loading()) {
    loadConversations();
    // Poll every 12 seconds for conversation updates
    _pollingTimer = Timer.periodic(const Duration(seconds: 12), (_) {
      loadConversations(silent: true);
    });
  }

  Future<void> loadConversations({bool silent = false}) async {
    if (!silent && state is! AsyncData) {
      state = const AsyncValue.loading();
    }
    try {
      final list = await _repo.getConversations();
      state = AsyncValue.data(list);
    } catch (e, st) {
      if (!silent) {
        state = AsyncValue.error(e, st);
      }
    }
  }

  Future<void> refresh() => loadConversations();

  Future<bool> deleteConversation(String conversationId) async {
    final success = await _repo.deleteConversation(conversationId);
    if (success) {
      final currentList = state.valueOrNull ?? [];
      state = AsyncValue.data(
        currentList.where((c) => c.id != conversationId).toList(),
      );
      return true;
    }
    return false;
  }

  @override
  void dispose() {
    _pollingTimer?.cancel();
    super.dispose();
  }
}

final conversationsProvider = StateNotifierProvider.autoDispose<ConversationsNotifier, AsyncValue<List<ChatConversationModel>>>((ref) {
  final repo = ref.watch(chatRepositoryProvider);
  return ConversationsNotifier(repo);
});

final unreadChatCountProvider = Provider.autoDispose<int>((ref) {
  final conversationsAsync = ref.watch(conversationsProvider);
  return conversationsAsync.maybeWhen(
    data: (list) => list.fold<int>(0, (sum, conv) => sum + conv.unreadCount),
    orElse: () => 0,
  );
});

// State for an active chat room
class ChatRoomState {
  final bool isLoading;
  final String conversationId;
  final String myProfileId;
  final Map<String, dynamic>? partnerProfile;
  final String? interestId;
  final bool isConnectionActive;
  final List<ChatMessageModel> messages;
  final int serverClockOffsetMs;
  final int disappearingMessagesSeconds;
  final int maxRetentionDays;
  final String? error;

  ChatRoomState({
    this.isLoading = false,
    required this.conversationId,
    this.myProfileId = '',
    this.partnerProfile,
    this.interestId,
    this.isConnectionActive = true,
    this.messages = const [],
    this.serverClockOffsetMs = 0,
    this.disappearingMessagesSeconds = chatMessageSeenTtlSeconds,
    this.maxRetentionDays = chatMessageMaxRetentionDays,
    this.error,
  });

  ChatRoomState copyWith({
    bool? isLoading,
    String? conversationId,
    String? myProfileId,
    Map<String, dynamic>? partnerProfile,
    String? interestId,
    bool clearInterestId = false,
    bool? isConnectionActive,
    List<ChatMessageModel>? messages,
    int? serverClockOffsetMs,
    int? disappearingMessagesSeconds,
    int? maxRetentionDays,
    String? error,
  }) {
    return ChatRoomState(
      isLoading: isLoading ?? this.isLoading,
      conversationId: conversationId ?? this.conversationId,
      myProfileId: myProfileId ?? this.myProfileId,
      partnerProfile: partnerProfile ?? this.partnerProfile,
      interestId: clearInterestId ? null : (interestId ?? this.interestId),
      isConnectionActive: isConnectionActive ?? this.isConnectionActive,
      messages: messages ?? this.messages,
      serverClockOffsetMs: serverClockOffsetMs ?? this.serverClockOffsetMs,
      disappearingMessagesSeconds: disappearingMessagesSeconds ?? this.disappearingMessagesSeconds,
      maxRetentionDays: maxRetentionDays ?? this.maxRetentionDays,
      error: error,
    );
  }
}

class ChatRoomNotifier extends StateNotifier<ChatRoomState> {
  final ChatRepository _repo;
  final String _conversationId;
  Timer? _pollTimer;
  Timer? _expiryPruneTimer;
  bool _isPollInFlight = false;
  int _pollGeneration = 0;

  ChatRoomNotifier(this._repo, this._conversationId)
      : super(ChatRoomState(isLoading: true, conversationId: _conversationId)) {
    loadMessages();
    // Poll every 3 seconds while chat room is open for reliable two-client sync
    _pollTimer = Timer.periodic(const Duration(seconds: 3), (_) {
      loadMessages(silent: true);
    });
    // Prune messages right at the 1-hour expiry boundary between server polls
    _expiryPruneTimer = Timer.periodic(const Duration(seconds: 15), (_) {
      _pruneExpiredLocally();
    });
  }

  DateTime _effectiveNow([int? overrideOffsetMs]) {
    final offset = overrideOffsetMs ?? state.serverClockOffsetMs;
    return DateTime.now().add(Duration(milliseconds: offset));
  }

  void _pruneExpiredLocally() {
    if (!mounted || state.messages.isEmpty) return;
    final effectiveNow = _effectiveNow();
    final remaining = state.messages.where((m) => !m.isExpiredAt(effectiveNow)).toList();
    if (remaining.length != state.messages.length) {
      state = state.copyWith(messages: remaining);
    }
  }

  Future<void> loadMessages({bool silent = false}) async {
    if (silent && _isPollInFlight) return;
    if (!silent && state.messages.isEmpty) {
      state = state.copyWith(isLoading: true);
    }
    _isPollInFlight = true;
    final requestGen = _pollGeneration;
    try {
      final res = await _repo.getConversationMessages(_conversationId);
      if (!mounted) return;
      // Ignore stale in-flight poll if a send/delete/clear happened while it was running
      if (silent && requestGen != _pollGeneration) return;

      final serverTime = res['serverTime'] as DateTime?;
      final offsetMs = serverTime != null
          ? serverTime.difference(DateTime.now()).inMilliseconds
          : state.serverClockOffsetMs;
      final effectiveNow = _effectiveNow(offsetMs);

      final rawMessages = (res['messages'] as List<ChatMessageModel>? ?? [])
          .where((m) => !m.isExpiredAt(effectiveNow))
          .toList();
      final serverInterestId = res['interestId']?.toString();
      final isActive = res['isConnectionActive'] as bool? ?? true;
      state = state.copyWith(
        isLoading: false,
        myProfileId: res['myProfileId']?.toString() ?? state.myProfileId,
        partnerProfile: res['partnerProfile'] as Map<String, dynamic>? ?? state.partnerProfile,
        interestId: serverInterestId,
        clearInterestId: !isActive || serverInterestId == null,
        isConnectionActive: isActive,
        serverClockOffsetMs: offsetMs,
        disappearingMessagesSeconds:
            res['disappearingMessagesSeconds'] as int? ?? state.disappearingMessagesSeconds,
        maxRetentionDays:
            res['maxRetentionDays'] as int? ?? state.maxRetentionDays,
        messages: rawMessages,
      );
    } catch (e) {
      if (!mounted) return;
      if (!silent) {
        state = state.copyWith(isLoading: false, error: e.toString());
      }
    } finally {
      _isPollInFlight = false;
    }
  }

  void markConnectionInactive() {
    _pollGeneration++;
    state = state.copyWith(
      isConnectionActive: false,
      clearInterestId: true,
    );
  }

  Future<SendMessageResult> sendMessage(String text) async {
    if (text.trim().isEmpty) {
      return const SendMessageResult();
    }
    if (!state.isConnectionActive) {
      return const SendMessageResult(
        isDisconnected: true,
        errorMessage: 'આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે. વાતચીત અને મેસેજિંગ આપમેળે બંધ કરેલ છે.',
      );
    }
    _pollGeneration++;
    final result = await _repo.sendMessage(
      conversationId: _conversationId,
      content: text,
    );
    if (!mounted) return result;
    if (result.message != null) {
      _pollGeneration++;
      final effectiveNow = _effectiveNow();
      final activeExisting = state.messages
          .where((m) => !m.isExpiredAt(effectiveNow) && m.id != result.message!.id)
          .toList();
      state = state.copyWith(
        messages: [...activeExisting, result.message!],
      );
    } else if (result.isDisconnected) {
      _pollGeneration++;
      state = state.copyWith(
        isConnectionActive: false,
        clearInterestId: true,
      );
    }
    return result;
  }

  Future<bool> clearMessages() async {
    _pollGeneration++;
    final success = await _repo.clearMessages(_conversationId);
    if (success && mounted) {
      _pollGeneration++;
      state = state.copyWith(messages: []);
      return true;
    }
    return false;
  }

  Future<bool> deleteMessage(String messageId) async {
    _pollGeneration++;
    final success = await _repo.deleteMessage(messageId);
    if (success && mounted) {
      _pollGeneration++;
      state = state.copyWith(
        messages: state.messages.where((m) => m.id != messageId).toList(),
      );
      return true;
    }
    return false;
  }

  Future<bool> deleteConversation() async {
    return _repo.deleteConversation(_conversationId);
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _expiryPruneTimer?.cancel();
    super.dispose();
  }
}

final chatRoomProvider = StateNotifierProvider.autoDispose.family<ChatRoomNotifier, ChatRoomState, String>((ref, conversationId) {
  final repo = ref.watch(chatRepositoryProvider);
  return ChatRoomNotifier(repo, conversationId);
});
