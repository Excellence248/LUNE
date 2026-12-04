import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import '../widgets/post_card.dart';
import 'profile.dart';

/// One post with all its replies, and a box to reply (to the post or to a reply).
class PostDetailScreen extends StatefulWidget {
  const PostDetailScreen({super.key, required this.postId, this.initial});
  final String postId;
  final Post? initial;
  @override
  State<PostDetailScreen> createState() => _PostDetailScreenState();
}

class _PostDetailScreenState extends State<PostDetailScreen> {
  late Post? post = widget.initial;
  List<Reply> replies = [];
  bool loading = true;
  String? error;
  Reply? replyingTo;
  final box = TextEditingController();
  final focus = FocusNode();
  bool sending = false;
  final likes = <String, ({bool active, int count})>{};

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    box.dispose();
    focus.dispose();
    super.dispose();
  }

  Future<void> load() async {
    try {
      final data = Post(asJson(await api.get('/api/posts/${widget.postId}')));
      if (mounted) setState(() { post = data; replies = data.replies.map(Reply.new).toList(); loading = false; error = null; });
    } catch (e) {
      if (mounted) setState(() { loading = false; error = e is ApiError ? e.message : 'This post couldn’t load.'; });
    }
  }

  Future<void> send() async {
    final text = box.text.trim();
    if (text.isEmpty || sending) return;
    setState(() => sending = true);
    final ok = await attempt(context, () => api.post('/api/posts/${widget.postId}/replies', {'content': text, if (replyingTo != null) 'parent_id': replyingTo!.id}));
    if (!mounted) return;
    setState(() => sending = false);
    if (ok) {
      box.clear();
      setState(() => replyingTo = null);
      focus.unfocus();
      load();
    }
  }

  Future<void> likeReply(Reply reply) => attempt(context, () async {
        final res = asJson(await api.post('/api/replies/${reply.id}/like'));
        if (mounted) setState(() => likes[reply.id] = (active: res['active'] == true, count: (res['count'] as num?)?.toInt() ?? 0));
      });

  @override
  Widget build(BuildContext context) {
    final me = context.watch<Session>().me;
    return Scaffold(
      appBar: AppBar(title: const Text('Post')),
      body: Column(children: [
        Expanded(
          child: post == null
              ? (loading ? const Center(child: CircularProgressIndicator()) : EmptyState(icon: Icons.search_off, title: 'Post not found', message: error))
              : RefreshIndicator(
                  onRefresh: load,
                  child: ListView(children: [
                    PostCard(post: post!, openOnTap: false, onDeleted: () => Navigator.pop(context)),
                    const Divider(),
                    if (loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
                    if (!loading && replies.isEmpty) const Padding(padding: EdgeInsets.all(28), child: Center(child: Text('No replies yet. Start the conversation.', style: TextStyle(color: Lune.muted)))),
                    for (final reply in replies) _ReplyTile(
                      reply: reply,
                      depth: reply.parentId == null ? 0 : 1,
                      liked: likes[reply.id]?.active ?? (me != null && reply.likes.any((l) => l['user_id'] == me.id)),
                      likeCount: likes[reply.id]?.count ?? reply.likes.length,
                      onLike: me == null ? null : () => likeReply(reply),
                      onReply: me == null ? null : () { setState(() => replyingTo = reply); focus.requestFocus(); },
                    ),
                    const SizedBox(height: 40),
                  ]),
                ),
        ),
        if (me != null)
          SafeArea(
            top: false,
            child: Container(
              decoration: const BoxDecoration(color: Lune.surface, border: Border(top: BorderSide(color: Lune.outline))),
              padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                if (replyingTo != null)
                  Row(children: [
                    Expanded(child: Text('Replying to @${replyingTo!.author.username}', style: const TextStyle(color: Lune.c300, fontSize: 13))),
                    IconButton(tooltip: 'Cancel', iconSize: 18, onPressed: () => setState(() => replyingTo = null), icon: const Icon(Icons.close)),
                  ]),
                Row(children: [
                  Expanded(child: TextField(controller: box, focusNode: focus, minLines: 1, maxLines: 5, maxLength: 1000, decoration: const InputDecoration(hintText: 'Post your reply', counterText: ''))),
                  IconButton(tooltip: 'Reply', onPressed: sending ? null : send, icon: sending ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.send, color: Lune.c300)),
                ]),
              ]),
            ),
          ),
      ]),
    );
  }
}

class _ReplyTile extends StatelessWidget {
  const _ReplyTile({required this.reply, required this.depth, required this.liked, required this.likeCount, this.onLike, this.onReply});
  final Reply reply;
  final int depth;
  final bool liked;
  final int likeCount;
  final VoidCallback? onLike;
  final VoidCallback? onReply;

  @override
  Widget build(BuildContext context) {
    final author = reply.author;
    void openProfile(String username) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(username: username)));
    return Padding(
      padding: EdgeInsets.fromLTRB(14 + depth * 36.0, 10, 14, 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        GestureDetector(onTap: () => openProfile(author.username), child: Avatar(author, size: depth == 0 ? 36 : 28)),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text.rich(TextSpan(children: [
              TextSpan(text: author.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              TextSpan(text: '  @${author.username} · ${ago(reply.createdAt)}', style: const TextStyle(color: Lune.faint, fontSize: 13)),
            ]), maxLines: 1, overflow: TextOverflow.ellipsis),
            if (reply.replyToUsername != null) Text('Replying to @${reply.replyToUsername}', style: const TextStyle(color: Lune.c300, fontSize: 12.5)),
            if (reply.content.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: RichBody(reply.content, onMention: openProfile)),
            if (reply.imageUrl != null) Padding(padding: const EdgeInsets.only(top: 6), child: GestureDetector(onTap: () => PhotoViewer.open(context, [reply.imageUrl!]),
                child: ClipRRect(borderRadius: BorderRadius.circular(12), child: SizedBox(height: 180, child: NetImage(reply.imageUrl!))))),
            Row(children: [
              TextButton.icon(onPressed: onReply, icon: const Icon(Icons.reply, size: 16), label: const Text('Reply'), style: TextButton.styleFrom(foregroundColor: Lune.faint)),
              TextButton.icon(onPressed: onLike, icon: Icon(liked ? Icons.favorite : Icons.favorite_border, size: 16), label: Text(likeCount > 0 ? '$likeCount' : 'Like'),
                  style: TextButton.styleFrom(foregroundColor: liked ? Lune.pink : Lune.faint)),
            ]),
          ]),
        ),
      ]),
    );
  }
}
