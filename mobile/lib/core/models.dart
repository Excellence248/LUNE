// Thin, read-only views over the JSON the server sends. Keeping the map means a new server field never
// breaks the app; the getters name what the screens use.

typedef Json = Map<String, dynamic>;

Json asJson(Object? value) => value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};
List<Json> asJsonList(Object? value) => value is List ? value.map(asJson).toList() : <Json>[];

class Author {
  Author(this.j);
  final Json j;
  String get id => (j['id'] ?? j['user_id'] ?? '') as String;
  String get username => (j['username'] ?? '') as String;
  String get displayName => (j['display_name'] ?? '') as String;
  String get avatarUrl => (j['avatar_url'] ?? '') as String;
  String get name => displayName.trim().isNotEmpty ? displayName.trim() : (username.isNotEmpty ? username : 'Someone');
  String get initial => (username.isNotEmpty ? username[0] : '?').toUpperCase();
}

class Profile extends Author {
  Profile(super.j);
  String get bio => (j['bio'] ?? '') as String;
  String get coverUrl => (j['cover_url'] ?? '') as String;
  Json get stats => asJson(j['stats']);
  int stat(String key) => (stats[key] as num?)?.toInt() ?? 0;
}

const reactionEmoji = {'like': '💜', 'love': '😍', 'haha': '😂', 'wow': '😮', 'sad': '😢', 'angry': '😡'};
const reactionLabel = {'like': 'Like', 'love': 'Love', 'haha': 'Haha', 'wow': 'Wow', 'sad': 'Sad', 'angry': 'Angry'};

class Post {
  Post(this.j);
  final Json j;
  String get id => j['id'] as String;
  String get userId => (j['user_id'] ?? '') as String;
  String get content => (j['content'] ?? '') as String;
  DateTime get createdAt => DateTime.tryParse('${j['created_at']}')?.toLocal() ?? DateTime.now();
  Author get author => Author(asJson(j['profiles']));
  List<String> get images => (j['images'] is List ? (j['images'] as List).cast<String>() : <String>[]);
  String? get videoUrl => j['video_url'] as String?;
  List<Json> get likes => asJsonList(j['likes']);
  List<Json> get reposts => asJsonList(j['reposts']);
  int get replyCount => (j['reply_count'] as num?)?.toInt() ?? asJsonList(j['replies']).length;
  List<Json> get replies => asJsonList(j['replies']);
  int? get views => (j['views'] as num?)?.toInt();
  Json? get poll => j['poll'] is Map ? asJson(j['poll']) : null;
  Json? get quote => j['quote'] is Map ? asJson(j['quote']) : null;
  int get quoteCount => (j['quote_count'] as num?)?.toInt() ?? 0;
  bool get edited => j['edited_at'] != null;
  String? reactionOf(String userId) {
    for (final like in likes) {
      if (like['user_id'] == userId) return (like['kind'] ?? 'like') as String;
    }
    return null;
  }

  bool repostedBy(String userId) => reposts.any((r) => r['user_id'] == userId);

  Post withReaction(String userId, String? kind) {
    final next = likes.where((l) => l['user_id'] != userId).toList();
    if (kind != null) next.add({'user_id': userId, 'kind': kind});
    return Post({...j, 'likes': next});
  }

  Post withRepost(String userId, bool active) {
    final next = reposts.where((r) => r['user_id'] != userId).toList();
    if (active) next.add({'user_id': userId});
    return Post({...j, 'reposts': next});
  }
}

class Reply {
  Reply(this.j);
  final Json j;
  String get id => j['id'] as String;
  String get userId => (j['user_id'] ?? '') as String;
  String get content => (j['content'] ?? '') as String;
  String? get parentId => j['parent_id'] as String?;
  String? get imageUrl => j['image_url'] as String?;
  String? get replyToUsername => j['reply_to_username'] as String?;
  DateTime get createdAt => DateTime.tryParse('${j['created_at']}')?.toLocal() ?? DateTime.now();
  Author get author => Author(asJson(j['profiles']));
  List<Json> get likes => asJsonList(j['likes']);
}

class Conversation {
  Conversation(this.j);
  final Json j;
  Author get peer => Author({...j, 'id': j['user_id']});
  String get peerId => j['user_id'] as String;
  String get lastContent => (j['last_content'] ?? '') as String;
  String get lastSenderId => (j['last_sender_id'] ?? '') as String;
  DateTime get lastAt => DateTime.tryParse('${j['last_at']}')?.toLocal() ?? DateTime.now();
  bool get lastRead => j['last_read'] == true;
  int get unread => (j['unread'] as num?)?.toInt() ?? 0;
  bool get pinned => j['pinned'] == true;
  bool get muted => j['muted'] == true;
  bool get archived => j['archived'] == true;
}

class Message {
  Message(this.j);
  final Json j;
  String get id => j['id'] as String;
  String get senderId => (j['sender_id'] ?? '') as String;
  String get kind => (j['kind'] ?? 'text') as String;
  String get content => (j['content'] ?? '') as String;
  DateTime get createdAt => DateTime.tryParse('${j['created_at']}')?.toLocal() ?? DateTime.now();
  bool get read => j['read_at'] != null;
  bool get deleted => j['deleted'] == true;
  bool get edited => j['edited_at'] != null;
  bool get forwarded => j['forwarded'] == true;
  String? get imageId => j['image_id'] as String?;
  String? get voiceId => j['voice_id'] as String?;
  int get durationMs => (j['duration_ms'] as num?)?.toInt() ?? 1000;
  List<int> get peaks => j['peaks'] is List ? (j['peaks'] as List).map((e) => (e as num).toInt()).toList() : const [];
  List<Json> get reactions => asJsonList(j['reactions']);
  String? get replyToId => j['reply_to_id'] as String?;
  String? get replySenderId => j['reply_sender_id'] as String?;
  String get replyPreview {
    if (j['reply_deleted'] == true) return '🚫 Deleted message';
    if (j['reply_voice'] == true) return '🎤 Voice message';
    if (j['reply_image'] == true) return '📷 ${(j['reply_content'] as String?)?.isNotEmpty == true ? j['reply_content'] : 'Photo'}';
    return (j['reply_content'] ?? '') as String;
  }

  String get preview => deleted ? 'This message was deleted' : kind == 'voice' ? '🎤 Voice message' : kind == 'image' ? '📷 ${content.isEmpty ? 'Photo' : content}' : content;
}

class StoryGroup {
  StoryGroup(this.j);
  final Json j;
  Author get user => Author(asJson(j['user']));
  /// Kept as one list, so marking a story seen or deleting one sticks while the viewer is open.
  late final List<Json> stories = asJsonList(j['stories']);
  bool get allSeen => stories.every((s) => s['seen'] == true);
}
