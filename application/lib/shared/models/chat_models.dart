const int chatMessageSeenTtlSeconds = 3600; // 1 hour after receiver views message
const int chatMessageMaxRetentionDays = 60; // Hard 60-day max retention for all messages
const int chatMessageMaxRetentionSeconds = chatMessageMaxRetentionDays * 24 * 60 * 60;
const int chatMessageTtlSeconds = chatMessageSeenTtlSeconds; // Backward-compatible alias

/// Parses a server ISO-8601 UTC timestamp into the user's local device timezone (e.g. IST +05:30).
/// Any timestamp string without an explicit timezone suffix ('Z' or +/-HH:MM) is treated as UTC
/// before calling `.toLocal()`, preventing 5h30m UTC-vs-IST display mismatches.
DateTime parseServerTimestampToLocal(dynamic raw, {DateTime? fallback}) {
  if (raw == null) return (fallback ?? DateTime.now()).toLocal();
  if (raw is DateTime) {
    return raw.isUtc ? raw.toLocal() : raw;
  }
  var str = raw.toString().trim();
  if (str.isEmpty) return (fallback ?? DateTime.now()).toLocal();

  if (str.contains(' ') && !str.contains('T')) {
    str = str.replaceFirst(' ', 'T');
  }

  final hasExplicitTz = RegExp(r'(Z|[+-]\d{2}:?\d{2})$', caseSensitive: false).hasMatch(str);
  final normalized = hasExplicitTz ? str : '${str}Z';
  final parsed = DateTime.tryParse(normalized) ?? DateTime.tryParse(str);
  if (parsed == null) return (fallback ?? DateTime.now()).toLocal();
  return parsed.toLocal();
}

class ChatMessageModel {
  final String id;
  final String conversationId;
  final String senderId;
  final String receiverId;
  final String content;
  final bool isRead;
  final DateTime? readAt;
  final DateTime createdAt;
  final DateTime expiresAt;

  static DateTime _resolveDefaultExpiresAt({
    required DateTime createdAt,
    required bool isRead,
    DateTime? readAt,
  }) {
    final maxExpiry = createdAt.add(const Duration(seconds: chatMessageMaxRetentionSeconds));
    if (isRead && readAt != null) {
      final seenExpiry = readAt.add(const Duration(seconds: chatMessageSeenTtlSeconds));
      return seenExpiry.isBefore(maxExpiry) ? seenExpiry : maxExpiry;
    }
    if (isRead) {
      return createdAt.add(const Duration(seconds: chatMessageSeenTtlSeconds));
    }
    // Unseen messages are NEVER deleted after 1 hour; capped only at 60 days.
    return maxExpiry;
  }

  ChatMessageModel({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.receiverId,
    required this.content,
    required this.isRead,
    this.readAt,
    required this.createdAt,
    DateTime? expiresAt,
  }) : expiresAt = expiresAt ??
            _resolveDefaultExpiresAt(
              createdAt: createdAt,
              isRead: isRead,
              readAt: readAt,
            );

  factory ChatMessageModel.fromJson(Map<String, dynamic> json) {
    final created = parseServerTimestampToLocal(
      json['createdAt'] ?? json['created_at'],
    );
    final isRead = json['isRead'] == true || json['is_read'] == 1 || json['is_read'] == true;
    final rawReadAt = json['readAt'] ?? json['read_at'];
    final readAt = (isRead && rawReadAt != null && rawReadAt.toString().trim().isNotEmpty)
        ? parseServerTimestampToLocal(rawReadAt)
        : null;
    final rawExpires = json['expiresAt'] ?? json['expires_at'];
    final expires = rawExpires != null
        ? parseServerTimestampToLocal(rawExpires)
        : _resolveDefaultExpiresAt(
            createdAt: created,
            isRead: isRead,
            readAt: readAt,
          );

    return ChatMessageModel(
      id: json['id']?.toString() ?? '',
      conversationId: json['conversationId']?.toString() ?? json['conversation_id']?.toString() ?? '',
      senderId: json['senderId']?.toString() ?? json['sender_id']?.toString() ?? '',
      receiverId: json['receiverId']?.toString() ?? json['receiver_id']?.toString() ?? '',
      content: json['content']?.toString() ?? '',
      isRead: isRead,
      readAt: readAt,
      createdAt: created,
      expiresAt: expires,
    );
  }

  bool isMe(String myProfileId) => senderId == myProfileId;

  bool isExpiredAt(DateTime effectiveNow) => !expiresAt.isAfter(effectiveNow);

  /// Parsed media attachment (null for plain text messages).
  ChatMedia? get media => ChatMedia.tryParse(content);
}

enum ChatMediaType { image, video, pdf }

/// Media attachments are stored inside the existing TEXT `content` column
/// using the format: `[IMAGE]url|filename`, `[VIDEO]url|filename`, `[PDF]url|filename`.
/// This keeps the database schema and API contract unchanged.
class ChatMedia {
  final ChatMediaType type;
  final String url;
  final String fileName;

  const ChatMedia({required this.type, required this.url, required this.fileName});

  static const Map<ChatMediaType, String> _tags = {
    ChatMediaType.image: '[IMAGE]',
    ChatMediaType.video: '[VIDEO]',
    ChatMediaType.pdf: '[PDF]',
  };

  /// Encodes a media attachment into a message content string.
  static String encode(ChatMediaType type, String url, String fileName) {
    final safeName = fileName.replaceAll('|', '_').replaceAll('\n', ' ');
    return '${_tags[type]}$url|$safeName';
  }

  static ChatMedia? tryParse(String? content) {
    if (content == null) return null;
    final text = content.trim();
    for (final entry in _tags.entries) {
      if (text.startsWith(entry.value)) {
        final body = text.substring(entry.value.length);
        final sep = body.indexOf('|');
        final url = (sep >= 0 ? body.substring(0, sep) : body).trim();
        final name = sep >= 0 ? body.substring(sep + 1).trim() : '';
        if (url.isEmpty) return null;
        final lower = url.toLowerCase();
        // Only allow http(s) or relative upload paths to be rendered.
        if (!(lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('/uploads/'))) {
          return null;
        }
        return ChatMedia(
          type: entry.key,
          url: url,
          fileName: name.isNotEmpty ? name : url.split('/').last,
        );
      }
    }
    return null;
  }

  /// Short human readable preview for conversation lists and notifications.
  static String previewText(String? content) {
    final media = tryParse(content);
    if (media == null) return content ?? '';
    switch (media.type) {
      case ChatMediaType.image:
        return '📷 ફોટો (Photo)';
      case ChatMediaType.video:
        return '🎥 વિડિયો (Video)';
      case ChatMediaType.pdf:
        return '📄 ${media.fileName}';
    }
  }
}

class ChatConversationModel {
  final String id;
  final String partnerProfileId;
  final String partnerName;
  final String? partnerPhotoUrl;
  final String partnerGender;
  final String? partnerMaritalStatus;
  final String partnerLocation;
  final String? partnerDesignation;
  final String? lastMessage;
  final DateTime? lastMessageAt;
  final int unreadCount;
  final bool isConnectionActive;
  final String? interestId;

  ChatConversationModel({
    required this.id,
    required this.partnerProfileId,
    required this.partnerName,
    this.partnerPhotoUrl,
    required this.partnerGender,
    this.partnerMaritalStatus,
    required this.partnerLocation,
    this.partnerDesignation,
    this.lastMessage,
    this.lastMessageAt,
    required this.unreadCount,
    this.isConnectionActive = true,
    this.interestId,
  });

  bool get isFemale {
    final g = partnerGender.toUpperCase();
    if (g.contains('FEMALE') || g.contains('WOMAN') || g.contains('GIRL') || g.contains('BRIDE') || g.contains('સ્ત્રી')) {
      return true;
    }
    final n = partnerName.toUpperCase();
    return n.contains('BEN') || n.contains('BAHEN') || n.contains('બેન') || n.contains('બહેન');
  }

  factory ChatConversationModel.fromJson(Map<String, dynamic> json) {
    final p = json['partnerProfile'] as Map<String, dynamic>?;
    String name = 'Candidate';
    String? photo;
    String gender = 'OTHER';
    String? maritalStatus;
    String location = 'Gujarat';
    String? designation;

    if (p != null) {
      final f = p['firstName']?.toString() ?? '';
      final l = p['lastName']?.toString() ?? '';
      name = '$f $l'.trim().isEmpty ? 'Candidate' : '$f $l'.trim();
      photo = p['photoUrl']?.toString();
      gender = p['gender']?.toString() ?? 'OTHER';
      maritalStatus = p['maritalStatus']?.toString();
      final city = p['city']?.toString() ?? '';
      final dist = p['district'] is Map ? (p['district']['name']?.toString() ?? '') : '';
      location = [if (city.isNotEmpty) city, if (dist.isNotEmpty) dist].join(', ');
      if (location.isEmpty) location = 'Gujarat';
      designation = p['designation']?.toString() ?? p['occupation']?.toString();
    }

    return ChatConversationModel(
      id: json['id']?.toString() ?? '',
      partnerProfileId: json['partnerProfileId']?.toString() ?? '',
      partnerName: name,
      partnerPhotoUrl: photo,
      partnerGender: gender,
      partnerMaritalStatus: maritalStatus,
      partnerLocation: location,
      partnerDesignation: designation,
      lastMessage: json['lastMessage']?.toString(),
      lastMessageAt: json['lastMessageAt'] != null
          ? parseServerTimestampToLocal(json['lastMessageAt'])
          : null,
      unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
      isConnectionActive: json['isConnectionActive'] as bool? ?? true,
      interestId: json['interestId']?.toString(),
    );
  }
}

class SendMessageResult {
  final ChatMessageModel? message;
  final bool isDisconnected;
  final String? errorMessage;

  const SendMessageResult({
    this.message,
    this.isDisconnected = false,
    this.errorMessage,
  });

  bool get success => message != null;
}

class ConnectionStatusResponse {
  final String status; // NONE, PENDING_SENT, PENDING_RECEIVED, ACCEPTED, DECLINED, SELF
  final String? interestId;
  final String? conversationId;

  ConnectionStatusResponse({
    required this.status,
    this.interestId,
    this.conversationId,
  });

  factory ConnectionStatusResponse.fromJson(Map<String, dynamic> json) {
    return ConnectionStatusResponse(
      status: json['status']?.toString() ?? 'NONE',
      interestId: json['interestId']?.toString(),
      conversationId: json['conversationId']?.toString(),
    );
  }
}
