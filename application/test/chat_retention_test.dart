import 'package:flutter_test/flutter_test.dart';
import 'package:application/shared/models/chat_models.dart';

void main() {
  group('ChatMessageModel seen-based 1h & 60-day retention', () {
    test('unseen message does NOT expire after 1 hour; expiresAt defaults to createdAt + 60 days', () {
      final createdAt = DateTime.now().subtract(const Duration(hours: 5));
      final msg = ChatMessageModel.fromJson({
        'id': 'm-unseen',
        'conversationId': 'c-1',
        'senderId': 'p-1',
        'receiverId': 'p-2',
        'content': 'Hello, not seen yet',
        'isRead': false,
        'readAt': null,
        'createdAt': createdAt.toUtc().toIso8601String(),
      });

      expect(msg.isRead, isFalse);
      expect(msg.readAt, isNull);
      expect(msg.isExpiredAt(DateTime.now()), isFalse);
      expect(
        msg.expiresAt.difference(msg.createdAt).inDays,
        chatMessageMaxRetentionDays,
      );
      // Must be expired after 60 days + 1 minute
      expect(
        msg.isExpiredAt(createdAt.add(const Duration(days: 60, minutes: 1))),
        isTrue,
      );
    });

    test('seen message expires exactly 1 hour after readAt (not createdAt)', () {
      final createdAt = DateTime.now().subtract(const Duration(hours: 6));
      final readAt = DateTime.now().subtract(const Duration(minutes: 20));
      final msg = ChatMessageModel.fromJson({
        'id': 'm-seen',
        'conversationId': 'c-1',
        'senderId': 'p-1',
        'receiverId': 'p-2',
        'content': 'Seen 20 minutes ago',
        'isRead': true,
        'readAt': readAt.toUtc().toIso8601String(),
        'createdAt': createdAt.toUtc().toIso8601String(),
      });

      expect(msg.isRead, isTrue);
      expect(msg.readAt, isNotNull);
      // Still active 20 minutes after readAt (even though 6 hours after createdAt)
      expect(msg.isExpiredAt(DateTime.now()), isFalse);
      // Expires 1 hour after readAt
      expect(
        msg.isExpiredAt(readAt.add(const Duration(hours: 1, seconds: 1))),
        isTrue,
      );
    });

    test('seen message near 60-day boundary is capped at createdAt + 60 days', () {
      final createdAt = DateTime.now().subtract(const Duration(days: 59, hours: 23, minutes: 45));
      final readAt = DateTime.now();
      final msg = ChatMessageModel.fromJson({
        'id': 'm-cap',
        'conversationId': 'c-1',
        'senderId': 'p-1',
        'receiverId': 'p-2',
        'content': 'Seen 15m before 60d cap',
        'isRead': true,
        'readAt': readAt.toUtc().toIso8601String(),
        'createdAt': createdAt.toUtc().toIso8601String(),
      });

      final sixtyDayCap = createdAt.add(const Duration(days: 60));
      expect(
        msg.expiresAt.difference(sixtyDayCap).inSeconds.abs(),
        lessThanOrEqualTo(1),
      );
    });
  });
}
