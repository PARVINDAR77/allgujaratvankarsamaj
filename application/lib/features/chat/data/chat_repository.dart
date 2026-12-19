import 'dart:typed_data';
import 'package:dio/dio.dart';
import '../../../shared/models/chat_models.dart';

class ChatRepository {
  final Dio _dio;

  ChatRepository(this._dio);

  Future<List<ChatConversationModel>> getConversations() async {
    final res = await _dio.get(
      '/chat/conversations',
      queryParameters: {'_t': DateTime.now().millisecondsSinceEpoch},
      options: Options(
        headers: const {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
        },
      ),
    );
    if (res.data is List) {
      return (res.data as List)
          .map((item) => ChatConversationModel.fromJson(item as Map<String, dynamic>))
          .toList();
    }
    return [];
  }

  Future<Map<String, dynamic>> getConversationMessages(String conversationId) async {
    final res = await _dio.get(
      '/chat/conversations/$conversationId/messages',
      queryParameters: {'_t': DateTime.now().millisecondsSinceEpoch},
      options: Options(
        headers: const {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
        },
      ),
    );
    if (res.data is Map<String, dynamic>) {
      final data = res.data as Map<String, dynamic>;
      final rawMessages = data['messages'] as List? ?? [];
      final messages = rawMessages
          .map((m) => ChatMessageModel.fromJson(m as Map<String, dynamic>))
          .toList();
      return {
        'conversationId': data['conversationId']?.toString() ?? conversationId,
        'myProfileId': data['myProfileId']?.toString() ?? '',
        'partnerProfile': data['partnerProfile'],
        'interestId': data['interestId']?.toString(),
        'isConnectionActive': data['isConnectionActive'] as bool? ?? true,
        'serverTime': data['serverTime'] != null
            ? parseServerTimestampToLocal(data['serverTime'])
            : null,
        'disappearingMessagesSeconds':
            (data['disappearingMessagesSeconds'] as num?)?.toInt() ?? chatMessageSeenTtlSeconds,
        'maxRetentionDays':
            (data['maxRetentionDays'] as num?)?.toInt() ?? chatMessageMaxRetentionDays,
        'messages': messages,
      };
    }
    throw Exception('Invalid conversation payload');
  }

  Future<Map<String, dynamic>?> getOrCreateConversation(String partnerProfileId) async {
    try {
      final res = await _dio.get(
        '/chat/conversation-with/$partnerProfileId',
        queryParameters: {'_t': DateTime.now().millisecondsSinceEpoch},
        options: Options(
          headers: const {
            'Cache-Control': 'no-cache',
            'Pragma': 'no-cache',
          },
        ),
      );
      if (res.data is Map<String, dynamic>) {
        final data = res.data as Map<String, dynamic>;
        final rawMessages = data['messages'] as List? ?? [];
        final messages = rawMessages
            .map((m) => ChatMessageModel.fromJson(m as Map<String, dynamic>))
            .toList();
        return {
          'conversationId': data['conversationId']?.toString() ?? '',
          'myProfileId': data['myProfileId']?.toString() ?? '',
          'partnerProfile': data['partnerProfile'],
          'interestId': data['interestId']?.toString(),
          'isConnectionActive': data['isConnectionActive'] as bool? ?? true,
          'serverTime': data['serverTime'] != null
              ? parseServerTimestampToLocal(data['serverTime'])
              : null,
          'disappearingMessagesSeconds':
              (data['disappearingMessagesSeconds'] as num?)?.toInt() ?? chatMessageSeenTtlSeconds,
          'maxRetentionDays':
              (data['maxRetentionDays'] as num?)?.toInt() ?? chatMessageMaxRetentionDays,
          'messages': messages,
        };
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<SendMessageResult> sendMessage({
    String? conversationId,
    String? receiverProfileId,
    required String content,
  }) async {
    try {
      final res = await _dio.post('/chat/messages', data: {
        if (conversationId != null) 'conversationId': conversationId,
        if (receiverProfileId != null) 'receiverProfileId': receiverProfileId,
        'content': content.trim(),
      });
      if (res.data is Map<String, dynamic>) {
        return SendMessageResult(
          message: ChatMessageModel.fromJson(res.data as Map<String, dynamic>),
        );
      }
      return const SendMessageResult(
        errorMessage: 'સંદેશો મોકલી શકાયો નથી (Could not send message)',
      );
    } on DioException catch (e) {
      final statusCode = e.response?.statusCode;
      final serverMsg = e.response?.data is Map
          ? e.response?.data['message']?.toString()
          : null;
      final isDisconnected = statusCode == 403;
      return SendMessageResult(
        isDisconnected: isDisconnected,
        errorMessage: serverMsg ??
            (isDisconnected
                ? 'આ સભ્ય સાથેનો સંબંધ રદ થયેલ છે, જેથી મેસેજ બંધ કરવામાં આવ્યા છે (Connection removed. Messaging stopped.)'
                : 'સંદેશો મોકલી શકાયો નથી (Could not send message)'),
      );
    } catch (_) {
      return const SendMessageResult(
        errorMessage: 'સંદેશો મોકલી શકાયો નથી (Could not send message)',
      );
    }
  }

  Future<void> markAsRead(String conversationId) async {
    try {
      await _dio.patch('/chat/conversations/$conversationId/read');
    } catch (_) {}
  }

  Future<bool> deleteConversation(String conversationId) async {
    try {
      final res = await _dio.delete('/chat/conversations/$conversationId');
      return res.statusCode == 200 || res.statusCode == 204;
    } catch (_) {
      return false;
    }
  }

  Future<bool> clearMessages(String conversationId) async {
    try {
      final res = await _dio.delete('/chat/conversations/$conversationId/messages');
      return res.statusCode == 200 || res.statusCode == 204;
    } catch (_) {
      return false;
    }
  }

  Future<bool> deleteMessage(String messageId) async {
    try {
      final res = await _dio.delete('/chat/messages/$messageId');
      return res.statusCode == 200 || res.statusCode == 204;
    } catch (_) {
      return false;
    }
  }

  /// Uploads a chat attachment (image, video or PDF) and returns its public URL.
  /// Throws an [Exception] with a user-friendly message on failure.
  Future<String> uploadChatMedia({
    required Uint8List bytes,
    required String fileName,
    required String mimeType,
  }) async {
    try {
      final formData = FormData.fromMap({
        'file': MultipartFile.fromBytes(
          bytes,
          filename: fileName,
          contentType: DioMediaType.parse(mimeType),
        ),
      });
      final res = await _dio.post(
        '/storage/upload',
        data: formData,
        options: Options(
          sendTimeout: const Duration(minutes: 3),
          receiveTimeout: const Duration(minutes: 1),
        ),
      );
      final url = res.data is Map ? res.data['url']?.toString() : null;
      if (url == null || url.isEmpty) {
        throw Exception('Upload failed. Please try again.');
      }
      return url.startsWith('http') ? url : 'https://allgujaratvankarsamaj.com$url';
    } on DioException catch (e) {
      final msg = e.response?.data is Map ? e.response?.data['message']?.toString() : null;
      throw Exception(msg ?? 'Upload failed. Please check your internet connection.');
    }
  }

  Future<ConnectionStatusResponse> getConnectionStatus(String targetProfileId) async {
    try {
      final res = await _dio.get('/interests/status/$targetProfileId');
      if (res.data is Map<String, dynamic>) {
        return ConnectionStatusResponse.fromJson(res.data as Map<String, dynamic>);
      }
      return ConnectionStatusResponse(status: 'NONE');
    } catch (_) {
      return ConnectionStatusResponse(status: 'NONE');
    }
  }

  Future<Map<String, dynamic>> sendConnectionRequest(String targetProfileId) async {
    try {
      final res = await _dio.post('/interests', data: {
        'targetProfileId': targetProfileId,
      });
      return {
        'success': true,
        'status': res.data?['status'] ?? 'PENDING_SENT',
        'message': res.data?['message'] ?? 'Connection request sent successfully',
      };
    } on DioException catch (e) {
      final msg = e.response?.data?['message'] ?? 'Could not send request';
      return {'success': false, 'message': msg.toString()};
    } catch (e) {
      return {'success': false, 'message': e.toString()};
    }
  }

  Future<Map<String, dynamic>> acceptConnectionRequest(String interestId) async {
    try {
      final res = await _dio.patch('/interests/$interestId/accept');
      return {
        'success': true,
        'status': 'ACCEPTED',
        'conversationId': res.data?['conversationId'],
      };
    } catch (e) {
      return {'success': false, 'message': e.toString()};
    }
  }

  Future<Map<String, dynamic>> declineConnectionRequest(String interestId) async {
    try {
      await _dio.patch('/interests/$interestId/decline');
      return {'success': true, 'status': 'DECLINED'};
    } catch (e) {
      return {'success': false, 'message': e.toString()};
    }
  }

  Future<Map<String, dynamic>> cancelConnectionRequest(String interestId) async {
    try {
      final res = await _dio.patch('/interests/$interestId/cancel');
      return {
        'success': true,
        'status': 'NONE',
        'message': res.data?['message'] ?? 'Connection request cancelled successfully',
      };
    } on DioException catch (e) {
      final msg = e.response?.data?['message'] ?? 'Could not cancel request';
      return {'success': false, 'message': msg.toString()};
    } catch (e) {
      return {'success': false, 'message': e.toString()};
    }
  }

  Future<Map<String, dynamic>> disconnectConnection(String interestId) async {
    try {
      final res = await _dio.patch('/interests/$interestId/disconnect');
      return {
        'success': true,
        'status': 'DECLINED',
        'message': res.data?['message'] ?? 'Connection disconnected successfully',
      };
    } on DioException catch (e) {
      final msg = e.response?.data?['message'] ?? 'Could not disconnect connection';
      return {'success': false, 'message': msg.toString()};
    } catch (e) {
      return {'success': false, 'message': e.toString()};
    }
  }

  Future<List<Map<String, dynamic>>> getMutualInterests() async {
    try {
      final res = await _dio.get('/interests/mutual');
      if (res.data is List) {
        return List<Map<String, dynamic>>.from(res.data);
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  Future<List<Map<String, dynamic>>> getReceivedInterests() async {
    try {
      final res = await _dio.get('/interests/received');
      if (res.data is List) {
        return List<Map<String, dynamic>>.from(res.data);
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  Future<List<Map<String, dynamic>>> getSentInterests() async {
    try {
      final res = await _dio.get('/interests/sent');
      if (res.data is List) {
        return List<Map<String, dynamic>>.from(res.data);
      }
      return [];
    } catch (_) {
      return [];
    }
  }
}
