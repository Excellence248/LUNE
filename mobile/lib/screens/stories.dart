import 'dart:async';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

const storyBackgrounds = <String, List<Color>>{
  'violet': [Color(0xFF7C3AED), Color(0xFF86198F)],
  'midnight': [Color(0xFF1E1B4B), Color(0xFF020617)],
  'rose': [Color(0xFFF43F5E), Color(0xFFA21CAF)],
  'teal': [Color(0xFF14B8A6), Color(0xFF075985)],
  'amber': [Color(0xFFFBBF24), Color(0xFFE11D48)],
  'slate': [Color(0xFF475569), Color(0xFF0F172A)],
};

/// The row of story circles at the top of Home: yours first, then unseen, then seen.
class StoriesBar extends StatefulWidget {
  const StoriesBar({super.key});
  @override
  State<StoriesBar> createState() => StoriesBarState();
}

class StoriesBarState extends State<StoriesBar> {
  List<StoryGroup> groups = [];
  bool available = false;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final data = asJson(await api.get('/api/stories'));
      if (mounted) setState(() { available = data['available'] == true; groups = asJsonList(data['groups']).map(StoryGroup.new).toList(); });
    } catch (_) {}
  }

  Future<void> open(int index) async {
    await Navigator.of(context).push(PageRouteBuilder(opaque: true, pageBuilder: (_, __, ___) => StoryViewer(groups: groups, start: index)));
    load();
  }

  Future<void> create() async {
    final posted = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const StoryComposer(), fullscreenDialog: true));
    if (posted == true) load();
  }

  @override
  Widget build(BuildContext context) {
    final me = context.watch<Session>().me;
    if (!available || me == null) return const SizedBox.shrink();
    final mine = groups.indexWhere((g) => g.user.id == me.id);
    final others = [for (var i = 0; i < groups.length; i++) if (groups[i].user.id != me.id) i];
    return SizedBox(
      height: 104,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        children: [
          _Bubble(
            author: me,
            label: 'Your story',
            seen: mine < 0 || groups[mine].allSeen,
            badge: true,
            onTap: () => mine >= 0 ? open(mine) : create(),
            onBadge: create,
          ),
          for (final i in others) _Bubble(author: groups[i].user, label: groups[i].user.name, seen: groups[i].allSeen, onTap: () => open(i)),
        ],
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.author, required this.label, required this.seen, required this.onTap, this.badge = false, this.onBadge});
  final Author author;
  final String label;
  final bool seen;
  final bool badge;
  final VoidCallback onTap;
  final VoidCallback? onBadge;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: '$label${seen ? '' : ', new'}',
        child: SizedBox(
          width: 76,
          child: Column(children: [
            Stack(clipBehavior: Clip.none, children: [
              GestureDetector(
                onTap: onTap,
                child: Container(
                  padding: const EdgeInsets.all(2.5),
                  decoration: BoxDecoration(shape: BoxShape.circle, color: seen ? Colors.white24 : null,
                      gradient: seen ? null : const LinearGradient(colors: [Color(0xFFFCD34D), Color(0xFFD946EF), Lune.c400], begin: Alignment.bottomLeft, end: Alignment.topRight)),
                  child: Container(padding: const EdgeInsets.all(2), decoration: const BoxDecoration(shape: BoxShape.circle, color: Lune.background), child: Avatar(author, size: 56)),
                ),
              ),
              if (badge)
                Positioned(
                  right: -2,
                  bottom: -2,
                  child: GestureDetector(
                    onTap: onBadge,
                    child: Container(
                      decoration: BoxDecoration(color: Lune.c500, shape: BoxShape.circle, border: Border.all(color: Lune.background, width: 2)),
                      padding: const EdgeInsets.all(2),
                      child: const Icon(Icons.add, size: 16, color: Colors.white),
                    ),
                  ),
                ),
            ]),
            const SizedBox(height: 4),
            Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: seen ? Lune.muted : Colors.white)),
          ]),
        ),
      );
}

/// Plays stories full screen: tap right for next, left for back, hold to pause, swipe down to close.
class StoryViewer extends StatefulWidget {
  const StoryViewer({super.key, required this.groups, required this.start});
  final List<StoryGroup> groups;
  final int start;
  @override
  State<StoryViewer> createState() => _StoryViewerState();
}

class _StoryViewerState extends State<StoryViewer> with SingleTickerProviderStateMixin {
  late int group = widget.start;
  late int index = _firstUnseen(widget.start);
  late final AnimationController progress = AnimationController(vsync: this)..addStatusListener((s) { if (s == AnimationStatus.completed) next(); });
  final reply = TextEditingController();
  final replyFocus = FocusNode();
  bool loaded = false;

  int _firstUnseen(int g) {
    final i = widget.groups[g].stories.indexWhere((s) => s['seen'] != true);
    return i < 0 ? 0 : i;
  }

  Json get story => widget.groups[group].stories[index];
  bool get mine => widget.groups[group].user.id == context.read<Session>().me?.id;

  @override
  void initState() {
    super.initState();
    replyFocus.addListener(() => replyFocus.hasFocus ? progress.stop() : progress.forward());
    WidgetsBinding.instance.addPostFrameCallback((_) => show());
  }

  @override
  void dispose() {
    progress.dispose();
    reply.dispose();
    replyFocus.dispose();
    super.dispose();
  }

  void show() {
    final hasPicture = (story['media_url'] as String?)?.isNotEmpty == true;
    progress.duration = Duration(seconds: hasPicture ? 6 : 5);
    progress.value = 0;
    loaded = !hasPicture;
    if (loaded) progress.forward();
    if (!mine && story['seen'] != true) {
      story['seen'] = true;
      unawaited(api.post('/api/stories/${story['id']}/view').catchError((_) => null));
    }
    setState(() {});
  }

  void next() {
    if (index + 1 < widget.groups[group].stories.length) {
      index++;
    } else if (group + 1 < widget.groups.length) {
      group++;
      index = _firstUnseen(group);
    } else {
      Navigator.pop(context);
      return;
    }
    show();
  }

  void back() {
    if (index > 0) {
      index--;
    } else if (group > 0) {
      group--;
      index = widget.groups[group].stories.length - 1;
    }
    show();
  }

  Future<void> sendReply() async {
    final text = reply.text.trim();
    if (text.isEmpty) return;
    final about = (story['media_url'] as String?)?.isNotEmpty == true ? '📷 ${story['content'] ?? 'Photo'}' : '${story['content']}';
    final ok = await attempt(context, () => api.post('/api/messages/${widget.groups[group].user.id}', {'content': '↩ Replied to your story: “${about.length > 120 ? about.substring(0, 120) : about}”\n$text'}), success: 'Reply sent');
    if (ok) { reply.clear(); replyFocus.unfocus(); }
  }

  Future<void> viewers() async {
    progress.stop();
    try {
      final data = asJson(await api.get('/api/stories/${story['id']}/viewers'));
      final items = asJsonList(data['items']);
      if (!mounted) return;
      await showModalBottomSheet(
        context: context,
        showDragHandle: true,
        builder: (_) => SafeArea(
          child: items.isEmpty
              ? const Padding(padding: EdgeInsets.all(24), child: Text('No one has watched this yet.', style: TextStyle(color: Lune.muted)))
              : ListView(shrinkWrap: true, children: [
                  Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text('Viewed by ${items.length}', style: const TextStyle(fontWeight: FontWeight.w700))),
                  for (final v in items)
                    ListTile(leading: Avatar(Author(v), size: 38), title: Text(Author(v).name), trailing: Text(ago(DateTime.parse('${v['viewed_at']}').toLocal()), style: const TextStyle(color: Lune.faint))),
                ]),
        ),
      );
    } catch (e) {
      if (mounted) toast(context, e is ApiError ? e.message : 'Viewers couldn’t load.', error: true);
    }
    if (mounted) progress.forward();
  }

  Future<void> remove() async {
    progress.stop();
    final ok = await attempt(context, () => api.delete('/api/stories/${story['id']}'), success: 'Story deleted');
    if (!mounted) return;
    if (ok) {
      widget.groups[group].stories.removeAt(index);
      if (widget.groups[group].stories.isEmpty) return Navigator.pop(context);
      if (index >= widget.groups[group].stories.length) index--;
      show();
    } else {
      progress.forward();
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = widget.groups[group];
    final media = story['media_url'] as String?;
    final colors = storyBackgrounds[story['background']] ?? storyBackgrounds['violet']!;
    final created = DateTime.tryParse('${story['created_at']}')?.toLocal() ?? DateTime.now();
    return Scaffold(
      backgroundColor: Colors.black,
      resizeToAvoidBottomInset: true,
      body: GestureDetector(
        onVerticalDragEnd: (d) { if ((d.primaryVelocity ?? 0) > 300) Navigator.pop(context); },
        child: Stack(fit: StackFit.expand, children: [
          if (media != null && media.isNotEmpty)
            Center(
              child: Image.network(Api.abs(media), headers: api.imageHeaders, fit: BoxFit.contain,
                  frameBuilder: (context, child, frame, _) {
                    if (frame != null && !loaded) WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted && !loaded) { loaded = true; progress.forward(); } });
                    return frame == null ? const Center(child: CircularProgressIndicator()) : child;
                  }),
            )
          else
            Container(
              decoration: BoxDecoration(gradient: LinearGradient(colors: colors, begin: Alignment.topLeft, end: Alignment.bottomRight)),
              alignment: Alignment.center,
              padding: const EdgeInsets.all(32),
              child: Text('${story['content']}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w700, height: 1.3)),
            ),
          if (media != null && media.isNotEmpty && '${story['content'] ?? ''}'.isNotEmpty)
            Positioned(left: 16, right: 16, bottom: 110, child: Container(padding: const EdgeInsets.all(10), decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(12)),
                child: Text('${story['content']}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 15)))),
          // Tap zones: back on the left third, next on the rest. Holding pauses.
          Row(children: [
            Expanded(child: GestureDetector(behavior: HitTestBehavior.translucent, onTap: back, onLongPressStart: (_) => progress.stop(), onLongPressEnd: (_) => progress.forward())),
            Expanded(flex: 2, child: GestureDetector(behavior: HitTestBehavior.translucent, onTap: next, onLongPressStart: (_) => progress.stop(), onLongPressEnd: (_) => progress.forward())),
          ]),
          SafeArea(
            child: Column(children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 0),
                child: Row(children: [
                  for (var i = 0; i < g.stories.length; i++)
                    Expanded(
                      child: Container(
                        height: 3,
                        margin: const EdgeInsets.symmetric(horizontal: 2),
                        decoration: BoxDecoration(color: Colors.white30, borderRadius: BorderRadius.circular(2)),
                        child: i < index
                            ? Container(color: Colors.white)
                            : i == index
                                ? AnimatedBuilder(animation: progress, builder: (_, __) => FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: progress.value, child: Container(color: Colors.white)))
                                : null,
                      ),
                    ),
                ]),
              ),
              ListTile(
                leading: Avatar(g.user, size: 36),
                title: Text(mine ? 'Your story' : g.user.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text(ago(created), style: const TextStyle(color: Colors.white70)),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  if (mine) IconButton(tooltip: 'Delete story', icon: const Icon(Icons.delete_outline), onPressed: remove),
                  IconButton(tooltip: 'Close', icon: const Icon(Icons.close), onPressed: () => Navigator.pop(context)),
                ]),
              ),
              const Spacer(),
              Padding(
                padding: const EdgeInsets.all(12),
                child: mine
                    ? TextButton.icon(onPressed: viewers, icon: const Icon(Icons.visibility_outlined, color: Colors.white), label: Text('${story['view_count'] ?? 0} views', style: const TextStyle(color: Colors.white)))
                    : Row(children: [
                        Expanded(
                          child: TextField(
                            controller: reply,
                            focusNode: replyFocus,
                            onSubmitted: (_) => sendReply(),
                            decoration: InputDecoration(hintText: 'Reply to ${g.user.name}…', fillColor: Colors.black38,
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(30), borderSide: const BorderSide(color: Colors.white54))),
                          ),
                        ),
                        IconButton(tooltip: 'Send reply', icon: const Icon(Icons.send, color: Colors.white), onPressed: sendReply),
                      ]),
              ),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// A new story: text on a colour, or a photo with an optional caption.
class StoryComposer extends StatefulWidget {
  const StoryComposer({super.key});
  @override
  State<StoryComposer> createState() => _StoryComposerState();
}

class _StoryComposerState extends State<StoryComposer> {
  final text = TextEditingController();
  String background = 'violet';
  XFile? photo;
  bool posting = false;

  Future<void> pick() async {
    final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 1920, maxHeight: 1920, imageQuality: 85);
    if (file != null) setState(() => photo = file);
  }

  Future<void> share() async {
    if (posting || (photo == null && text.text.trim().isEmpty)) return;
    setState(() => posting = true);
    final ok = await attempt(context, () async {
      String? media;
      if (photo != null) media = await api.uploadMedia(await photo!.readAsBytes(), photo!.mimeType ?? (photo!.path.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'));
      await api.post('/api/stories', {'media_url': media, 'content': text.text.trim(), 'background': background});
    }, success: 'Your story is up for 24 hours');
    if (!mounted) return;
    setState(() => posting = false);
    if (ok) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final colors = storyBackgrounds[background]!;
    return Scaffold(
      appBar: AppBar(
        title: const Text('New story'),
        actions: [
          IconButton(tooltip: 'Add a photo', icon: const Icon(Icons.photo_outlined), onPressed: pick),
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: FilledButton(onPressed: posting ? null : share, child: posting ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('Share')),
          ),
        ],
      ),
      body: Column(children: [
        Expanded(
          child: Container(
            margin: const EdgeInsets.all(16),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(24), gradient: photo == null ? LinearGradient(colors: colors, begin: Alignment.topLeft, end: Alignment.bottomRight) : null, color: Colors.black),
            clipBehavior: Clip.antiAlias,
            child: photo != null
                ? Stack(fit: StackFit.expand, children: [
                    FutureBuilder(future: photo!.readAsBytes(), builder: (_, snap) => snap.hasData ? Image.memory(snap.data!, fit: BoxFit.contain) : const Center(child: CircularProgressIndicator())),
                    Positioned(right: 8, top: 8, child: IconButton.filledTonal(tooltip: 'Remove photo', onPressed: () => setState(() => photo = null), icon: const Icon(Icons.close))),
                  ])
                : Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: TextField(controller: text, maxLength: 700, maxLines: null, textAlign: TextAlign.center, autofocus: true,
                          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700),
                          decoration: const InputDecoration(filled: false, border: InputBorder.none, hintText: 'Type a status', hintStyle: TextStyle(color: Colors.white60), counterText: '')),
                    ),
                  ),
          ),
        ),
        if (photo != null)
          Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16), child: TextField(controller: text, maxLength: 700, decoration: const InputDecoration(hintText: 'Add a caption (optional)', counterText: '')))
        else
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                for (final entry in storyBackgrounds.entries)
                  GestureDetector(
                    onTap: () => setState(() => background = entry.key),
                    child: Semantics(
                      label: entry.key,
                      selected: background == entry.key,
                      child: Container(
                        margin: const EdgeInsets.symmetric(horizontal: 6),
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: entry.value), border: Border.all(color: background == entry.key ? Colors.white : Colors.transparent, width: 2.5)),
                      ),
                    ),
                  ),
              ]),
            ),
          ),
      ]),
    );
  }
}
