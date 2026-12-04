import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:video_player/video_player.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../screens/post_detail.dart';
import '../screens/profile.dart';
import '../screens/search.dart';
import 'common.dart';
import 'share_sheet.dart';

String postLink(String id) => '$kBaseUrl/post/$id';

/// One post in a list: author, text, pictures or video, poll, quote, and the actions row.
class PostCard extends StatefulWidget {
  const PostCard({super.key, required this.post, this.onDeleted, this.openOnTap = true});
  final Post post;
  final VoidCallback? onDeleted;
  final bool openOnTap;

  @override
  State<PostCard> createState() => _PostCardState();
}

class _PostCardState extends State<PostCard> {
  late Post post = widget.post;
  bool busy = false;

  @override
  void didUpdateWidget(PostCard old) {
    super.didUpdateWidget(old);
    if (old.post.j != widget.post.j) post = widget.post;
  }

  String? get myId => context.read<Session>().me?.id;

  Future<void> react(String? kind) async {
    final me = myId;
    if (me == null || busy) return;
    final before = post;
    setState(() { post = post.withReaction(me, kind); busy = true; });
    final ok = await attempt(context, () async {
      final res = asJson(await api.post('/api/posts/${post.id}/like', kind == null ? {'active': false} : {'kind': kind}));
      if (mounted) setState(() => post = before.withReaction(me, res['kind'] as String?));
    });
    if (!ok && mounted) setState(() => post = before);
    if (mounted) setState(() => busy = false);
  }

  Future<void> repost() async {
    final me = myId;
    if (me == null) return;
    await attempt(context, () async {
      final res = asJson(await api.post('/api/posts/${post.id}/repost'));
      if (mounted) setState(() => post = post.withRepost(me, res['active'] == true));
    }, success: post.repostedBy(me) ? 'Repost removed' : 'Reposted');
  }

  Future<void> bookmark() => attempt(context, () async {
        final res = asJson(await api.post('/api/posts/${post.id}/bookmark'));
        if (mounted) toast(context, res['active'] == true ? 'Saved to your bookmarks' : 'Removed from your bookmarks');
      });

  Future<void> vote(int option) => attempt(context, () async {
        final poll = await api.post('/api/posts/${post.id}/vote', {'option': option});
        if (mounted) setState(() => post = Post({...post.j, 'poll': poll}));
      });

  void openDetail() {
    if (!widget.openOnTap) return;
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => PostDetailScreen(postId: post.id, initial: post)));
  }

  void openProfile(String username) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(username: username)));

  Future<void> menu() async {
    final mine = post.userId == myId;
    final choice = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: const Icon(Icons.send_outlined), title: const Text('Send in a chat'), onTap: () => Navigator.pop(context, 'chat')),
          ListTile(leading: const Icon(Icons.share_outlined), title: const Text('Share…'), onTap: () => Navigator.pop(context, 'share')),
          ListTile(leading: const Icon(Icons.link), title: const Text('Copy link'), onTap: () => Navigator.pop(context, 'copy')),
          if (mine) ListTile(leading: const Icon(Icons.delete_outline, color: Colors.redAccent), title: const Text('Delete post', style: TextStyle(color: Colors.redAccent)), onTap: () => Navigator.pop(context, 'delete')),
          if (!mine) ListTile(leading: const Icon(Icons.flag_outlined), title: const Text('Report post'), onTap: () => Navigator.pop(context, 'report')),
        ]),
      ),
    );
    if (!mounted || choice == null) return;
    switch (choice) {
      case 'chat':
        await ShareSheet.show(context, title: 'Send in a chat', send: (ids) async {
          var sent = 0;
          for (final id in ids) {
            try {
              await api.post('/api/messages/$id', {'content': postLink(post.id)});
              sent++;
            } catch (_) {}
          }
          return sent;
        });
      case 'share':
        await SharePlus.instance.share(ShareParams(text: '${post.content.length > 100 ? '${post.content.substring(0, 100)}…' : post.content}\n${postLink(post.id)}'));
      case 'copy':
        await Clipboard.setData(ClipboardData(text: postLink(post.id)));
        if (mounted) toast(context, 'Link copied');
      case 'delete':
        final sure = await confirm(context, 'Delete this post?', 'It’s removed for everyone. This can’t be undone.', 'Delete');
        if (sure && mounted && await attempt(context, () => api.delete('/api/posts/${post.id}'), success: 'Post deleted')) widget.onDeleted?.call();
      case 'report':
        await attempt(context, () => api.post('/api/reports', {'target_type': 'post', 'target_id': post.id, 'reason': 'other', 'details': 'Reported from the app'}),
            success: 'Thanks. Our team will look at it.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = myId;
    final author = post.author;
    final mine = me != null ? post.reactionOf(me) : null;
    return InkWell(
      onTap: openDetail,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 8, 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          GestureDetector(onTap: () => openProfile(author.username), child: Avatar(author, size: 44)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: GestureDetector(onTap: () => openProfile(author.username), child: Text(author.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)))),
                const SizedBox(width: 6),
                Flexible(child: Text('@${author.username} · ${ago(post.createdAt)}${post.edited ? ' · edited' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Lune.faint, fontSize: 13.5))),
                const Spacer(),
                SizedBox(width: 32, height: 28, child: IconButton(padding: EdgeInsets.zero, iconSize: 18, icon: const Icon(Icons.more_horiz, color: Lune.faint), onPressed: menu)),
              ]),
              if (post.content.isNotEmpty) ...[
                const SizedBox(height: 2),
                RichBody(post.content, onMention: openProfile, onHashtag: (tag) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => SearchScreen(initial: '#$tag')))),
              ],
              if (post.images.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: ImageGrid(urls: post.images)),
              if (post.videoUrl != null) Padding(padding: const EdgeInsets.only(top: 10), child: VideoBox(url: post.videoUrl!)),
              if (post.poll != null) Padding(padding: const EdgeInsets.only(top: 10), child: PollView(poll: post.poll!, myId: me, onVote: vote)),
              if (post.quote != null) Padding(padding: const EdgeInsets.only(top: 10), child: QuoteBox(quote: post.quote!)),
              const SizedBox(height: 4),
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                _Action(icon: Icons.mode_comment_outlined, count: post.replyCount, onTap: openDetail, label: 'Replies'),
                _Action(icon: Icons.repeat, count: post.reposts.length, active: me != null && post.repostedBy(me), color: Lune.green, onTap: me == null ? null : repost, label: 'Repost'),
                ReactionButton(count: post.likes.length, likes: post.likes, mine: mine, onReact: me == null ? null : react),
                if (post.views != null) _Action(icon: Icons.bar_chart_rounded, count: post.views!, label: 'Views'),
                _Action(icon: Icons.bookmark_border, onTap: me == null ? null : bookmark, label: 'Save'),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}

Future<bool> confirm(BuildContext context, String title, String message, String action) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: Text(message),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: Text(action, style: const TextStyle(color: Colors.redAccent))),
        ],
      ),
    ) ??
    false;

class _Action extends StatelessWidget {
  const _Action({required this.icon, this.count, this.onTap, this.active = false, this.color, required this.label});
  final IconData icon;
  final int? count;
  final VoidCallback? onTap;
  final bool active;
  final Color? color;
  final String label;

  @override
  Widget build(BuildContext context) {
    final tint = active ? (color ?? Lune.c300) : Lune.faint;
    return Semantics(
      button: onTap != null,
      label: label,
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 18, color: tint),
            if (count != null && count! > 0) ...[const SizedBox(width: 4), Text(compact(count!), style: TextStyle(fontSize: 12.5, color: tint))],
          ]),
        ),
      ),
    );
  }
}

/// Tap to like (💜); press and hold for Love, Haha, Wow, Sad, Angry. The most used reactions show by the count.
class ReactionButton extends StatelessWidget {
  const ReactionButton({super.key, required this.count, required this.likes, required this.mine, required this.onReact});
  final int count;
  final List<Json> likes;
  final String? mine;
  final void Function(String? kind)? onReact;

  Future<void> _pick(BuildContext context) async {
    final box = context.findRenderObject() as RenderBox;
    final at = box.localToGlobal(Offset.zero);
    HapticFeedback.selectionClick();
    final kind = await showGeneralDialog<String>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close reactions',
      barrierColor: Colors.transparent,
      pageBuilder: (context, _, __) => Stack(children: [
        Positioned(
          left: (at.dx - 100).clamp(8.0, MediaQuery.of(context).size.width - 300),
          top: at.dy - 60,
          child: Material(
            color: Lune.surfaceHigh,
            elevation: 8,
            borderRadius: BorderRadius.circular(30),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                for (final entry in reactionEmoji.entries)
                  Tooltip(
                    message: reactionLabel[entry.key]!,
                    child: InkWell(
                      customBorder: const CircleBorder(),
                      onTap: () => Navigator.pop(context, entry.key),
                      child: Container(
                        padding: const EdgeInsets.all(7),
                        decoration: BoxDecoration(shape: BoxShape.circle, color: mine == entry.key ? Colors.white24 : null),
                        child: Text(entry.value, style: const TextStyle(fontSize: 26)),
                      ),
                    ),
                  ),
              ]),
            ),
          ),
        ),
      ]),
    );
    if (kind != null) onReact?.call(mine == kind ? null : kind);
  }

  @override
  Widget build(BuildContext context) {
    final counts = <String, int>{};
    for (final like in likes) {
      final kind = (like['kind'] ?? 'like') as String;
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
    final top = (counts.entries.toList()..sort((a, b) => b.value.compareTo(a.value))).take(3).map((e) => reactionEmoji[e.key] ?? '💜').toList();
    final showTop = top.length > 1 || (top.length == 1 && top.first != '💜' && top.first != reactionEmoji[mine]);
    final active = mine != null;
    return Semantics(
      button: true,
      label: active ? 'Your reaction: ${reactionLabel[mine]}. Tap to remove, hold for more' : 'Like, hold for more reactions',
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onReact == null ? null : () => onReact!(active ? null : 'like'),
        onLongPress: onReact == null ? null : () => _pick(context),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            if (active && mine != 'like')
              Text(reactionEmoji[mine]!, style: const TextStyle(fontSize: 17))
            else
              Icon(active ? Icons.favorite : Icons.favorite_border, size: 18, color: active ? Lune.pink : Lune.faint),
            if (showTop) ...[const SizedBox(width: 3), Text(top.join(), style: const TextStyle(fontSize: 11))],
            if (count > 0) ...[const SizedBox(width: 4), Text(compact(count), style: TextStyle(fontSize: 12.5, color: active ? Lune.pink : Lune.faint))],
          ]),
        ),
      ),
    );
  }
}

/// Up to 4 pictures in a grid (the 4th shows "+N"); tap opens them full screen.
class ImageGrid extends StatelessWidget {
  const ImageGrid({super.key, required this.urls});
  final List<String> urls;

  @override
  Widget build(BuildContext context) {
    final shown = urls.take(4).toList();
    Widget tile(int i, {double? height}) => GestureDetector(
          onTap: () => PhotoViewer.open(context, urls, i),
          child: Stack(fit: StackFit.expand, children: [
            NetImage(shown[i]),
            if (i == 3 && urls.length > 4) Container(color: Colors.black54, alignment: Alignment.center, child: Text('+${urls.length - 4}', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700))),
          ]),
        );
    final radius = BorderRadius.circular(16);
    if (shown.length == 1) {
      return ClipRRect(borderRadius: radius, child: ConstrainedBox(constraints: const BoxConstraints(maxHeight: 420), child: GestureDetector(onTap: () => PhotoViewer.open(context, urls), child: NetImage(shown[0], fit: BoxFit.cover, width: double.infinity))));
    }
    return ClipRRect(
      borderRadius: radius,
      child: AspectRatio(
        aspectRatio: 16 / 10,
        child: GridView.count(
          physics: const NeverScrollableScrollPhysics(),
          padding: EdgeInsets.zero,
          crossAxisCount: 2,
          mainAxisSpacing: 2,
          crossAxisSpacing: 2,
          childAspectRatio: shown.length == 2 ? 0.8 : 1.6,
          children: [for (var i = 0; i < shown.length; i++) tile(i)],
        ),
      ),
    );
  }
}

/// A post's video: a still frame with a play button; plays in place when tapped.
class VideoBox extends StatefulWidget {
  const VideoBox({super.key, required this.url});
  final String url;
  @override
  State<VideoBox> createState() => _VideoBoxState();
}

class _VideoBoxState extends State<VideoBox> {
  VideoPlayerController? controller;
  bool loading = false;

  Future<void> play() async {
    if (controller != null) {
      controller!.value.isPlaying ? await controller!.pause() : await controller!.play();
      setState(() {});
      return;
    }
    setState(() => loading = true);
    final next = VideoPlayerController.networkUrl(Uri.parse(Api.abs(widget.url)), httpHeaders: api.imageHeaders);
    try {
      await next.initialize();
      await next.play();
      next.addListener(() { if (mounted) setState(() {}); });
      setState(() { controller = next; loading = false; });
    } catch (_) {
      await next.dispose();
      if (mounted) { setState(() => loading = false); toast(context, 'This video could not be played.', error: true); }
    }
  }

  @override
  void dispose() {
    controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = controller;
    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: GestureDetector(
        onTap: play,
        child: AspectRatio(
          aspectRatio: c != null && c.value.isInitialized ? c.value.aspectRatio : 16 / 9,
          child: Stack(alignment: Alignment.center, children: [
            if (c != null) VideoPlayer(c) else Container(color: Colors.black),
            if (c == null || !c.value.isPlaying)
              loading ? const CircularProgressIndicator() : const CircleAvatar(radius: 28, backgroundColor: Colors.black54, child: Icon(Icons.play_arrow, size: 34, color: Colors.white)),
          ]),
        ),
      ),
    );
  }
}

class PollView extends StatelessWidget {
  const PollView({super.key, required this.poll, required this.myId, required this.onVote});
  final Json poll;
  final String? myId;
  final void Function(int option) onVote;

  @override
  Widget build(BuildContext context) {
    final options = (poll['options'] as List).cast<String>();
    final votes = asJsonList(poll['votes']);
    final closes = DateTime.tryParse('${poll['closes_at']}')?.toLocal();
    final open = closes == null || closes.isAfter(DateTime.now());
    final mine = votes.where((v) => v['user_id'] == myId).map((v) => (v['option'] as num).toInt()).firstOrNull;
    final showResults = mine != null || !open || myId == null;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (var i = 0; i < options.length; i++)
        Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: showResults
              ? _ResultBar(label: options[i], share: votes.isEmpty ? 0 : votes.where((v) => v['option'] == i).length / votes.length, mine: mine == i)
              : OutlinedButton(
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(40), shape: const StadiumBorder(), side: const BorderSide(color: Lune.c400)),
                  onPressed: () => onVote(i),
                  child: Text(options[i], style: const TextStyle(color: Lune.c200)),
                ),
        ),
      Text('${votes.length} ${votes.length == 1 ? 'vote' : 'votes'} · ${open ? (closes == null ? 'open' : 'closes ${ago(closes).replaceAll('now', 'soon')}') : 'final results'}',
          style: const TextStyle(color: Lune.faint, fontSize: 12.5)),
    ]);
  }
}

class _ResultBar extends StatelessWidget {
  const _ResultBar({required this.label, required this.share, required this.mine});
  final String label;
  final double share;
  final bool mine;
  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Stack(children: [
          Positioned.fill(child: FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: share, child: Container(color: (mine ? Lune.c500 : Colors.white).withValues(alpha: mine ? 0.45 : 0.12)))),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: Row(children: [
              Expanded(child: Text(label, style: TextStyle(fontWeight: mine ? FontWeight.w700 : FontWeight.w400))),
              Text('${(share * 100).round()}%', style: const TextStyle(fontWeight: FontWeight.w600)),
            ]),
          ),
        ]),
      );
}

class QuoteBox extends StatelessWidget {
  const QuoteBox({super.key, required this.quote});
  final Json quote;
  @override
  Widget build(BuildContext context) {
    final author = Author(asJson(quote['profiles']));
    final images = quote['images'] is List ? (quote['images'] as List).cast<String>() : <String>[];
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => PostDetailScreen(postId: quote['id'] as String))),
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(border: Border.all(color: Lune.outline), borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [Avatar(author, size: 20), const SizedBox(width: 6), Flexible(child: Text('${author.name} @${author.username}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)))]),
          if ('${quote['content'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('${quote['content']}', maxLines: 4, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14))),
          if (images.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: ClipRRect(borderRadius: BorderRadius.circular(10), child: SizedBox(height: 120, width: double.infinity, child: NetImage(images.first)))),
        ]),
      ),
    );
  }
}
