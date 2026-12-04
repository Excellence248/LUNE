import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import 'post_detail.dart';
import 'profile.dart';

/// Likes, replies, follows, mentions and reposts, newest first. Opening the tab marks them read.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key, this.onRead});
  final VoidCallback? onRead;
  @override
  State<NotificationsScreen> createState() => NotificationsScreenState();
}

class NotificationsScreenState extends State<NotificationsScreen> {
  List<Json> items = [];
  bool loading = true;
  String? error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final data = asJson(await api.get('/api/notifications', query: {'limit': 100}));
      if (!mounted) return;
      setState(() { items = asJsonList(data['items']); loading = false; error = null; });
      if ((data['unread'] as num? ?? 0) > 0) {
        await api.post('/api/notifications/read');
        widget.onRead?.call();
      }
    } catch (e) {
      if (mounted) setState(() { loading = false; error = e is ApiError ? e.message : 'Notifications couldn’t load.'; });
    }
  }

  static const _icons = {
    'like': (Icons.favorite, Lune.pink),
    'repost': (Icons.repeat, Lune.green),
    'reply': (Icons.mode_comment, Lune.c300),
    'follow': (Icons.person_add, Lune.sky),
    'mention': (Icons.alternate_email, Lune.amber),
  };

  String _verb(String type) => switch (type) {
        'like' => 'liked your post',
        'repost' => 'reposted your post',
        'reply' => 'replied to your post',
        'follow' => 'followed you',
        'mention' => 'mentioned you',
        'quote' => 'quoted your post',
        _ => type.replaceAll('_', ' '),
      };

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Activity')),
        body: RefreshIndicator(
          onRefresh: load,
          child: loading
              ? const Center(child: CircularProgressIndicator())
              : items.isEmpty
                  ? ListView(children: [SizedBox(height: 420, child: EmptyState(icon: Icons.notifications_none, title: error ?? 'No activity yet', message: error == null ? 'Likes, replies and new followers show up here.' : null))])
                  : ListView.separated(
                      itemCount: items.length,
                      separatorBuilder: (_, __) => const Divider(),
                      itemBuilder: (_, i) {
                        final n = items[i];
                        final actor = Author(asJson(n['actor_profile']));
                        final type = '${n['type']}';
                        final (icon, color) = _icons[type] ?? (Icons.notifications, Lune.c300);
                        return ListTile(
                          tileColor: n['read'] == true ? null : Lune.c500.withValues(alpha: 0.07),
                          leading: Stack(clipBehavior: Clip.none, children: [
                            Avatar(actor, size: 42),
                            Positioned(right: -4, bottom: -4, child: CircleAvatar(radius: 10, backgroundColor: Lune.background, child: Icon(icon, size: 13, color: color))),
                          ]),
                          title: Text.rich(TextSpan(children: [TextSpan(text: actor.name, style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: ' ${_verb(type)}')])),
                          subtitle: Text(ago(DateTime.tryParse('${n['created_at']}')?.toLocal() ?? DateTime.now()), style: const TextStyle(color: Lune.faint)),
                          onTap: () => Navigator.of(context).push(MaterialPageRoute(
                              builder: (_) => n['post_id'] != null ? PostDetailScreen(postId: '${n['post_id']}') : ProfileScreen(username: actor.username))),
                        );
                      },
                    ),
        ),
      );
}
