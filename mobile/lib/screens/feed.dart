import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import '../widgets/post_card.dart';
import 'compose.dart';
import 'stories.dart';

/// Home: stories, a "what's happening" box, and the For you / Following feed.
class FeedScreen extends StatefulWidget {
  const FeedScreen({super.key});
  @override
  State<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends State<FeedScreen> with WidgetsBindingObserver {
  List<Post> posts = [];
  bool loading = true;
  bool hasMore = false;
  bool loadingMore = false;
  String? error;
  int limit = 30;
  bool followingOnly = false;
  Timer? timer;
  final stories = GlobalKey<StoriesBarState>();
  final scroller = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
    timer = Timer.periodic(const Duration(seconds: 30), (_) => load(quiet: true));
    scroller.addListener(() {
      if (hasMore && !loadingMore && scroller.position.extentAfter < 800) loadMore();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    scroller.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) load(quiet: true);
  }

  Future<void> load({bool quiet = false}) async {
    try {
      final data = asJson(await api.get('/api/posts', query: {'limit': limit}));
      if (!mounted) return;
      setState(() {
        posts = asJsonList(data['items']).map(Post.new).toList();
        hasMore = data['hasMore'] == true;
        error = null;
        loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        loading = false;
        if (!quiet || posts.isEmpty) error = e is ApiError ? e.message : 'The feed couldn’t load.';
      });
    }
  }

  Future<void> loadMore() async {
    if (limit >= 500) return;
    setState(() { loadingMore = true; limit += 30; });
    await load(quiet: true);
    if (mounted) setState(() => loadingMore = false);
  }

  Future<void> refresh() async {
    await Future.wait([load(), stories.currentState?.load() ?? Future.value()]);
  }

  Future<void> compose() async {
    final posted = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const ComposeScreen(), fullscreenDialog: true));
    if (posted == true) load();
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final shown = followingOnly ? posts.where((p) => p.userId == session.me?.id || session.following.contains(p.userId)).toList() : posts;
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [
          ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.asset('assets/icon.png', width: 30, height: 30)),
          const SizedBox(width: 10),
          const Text('Lune'),
        ]),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(44),
          child: Row(children: [
            for (final (label, value) in [('For you', false), ('Following', true)])
              Expanded(
                child: InkWell(
                  onTap: () => setState(() => followingOnly = value),
                  child: Container(
                    height: 44,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(border: Border(bottom: BorderSide(color: followingOnly == value ? Lune.c400 : Colors.transparent, width: 2.5))),
                    child: Text(label, style: TextStyle(fontWeight: FontWeight.w600, color: followingOnly == value ? Colors.white : Lune.muted)),
                  ),
                ),
              ),
          ]),
        ),
      ),
      floatingActionButton: FloatingActionButton(onPressed: compose, tooltip: 'New post', backgroundColor: Lune.c500, child: const Icon(Icons.edit_outlined, color: Colors.white)),
      body: RefreshIndicator(
        onRefresh: refresh,
        child: CustomScrollView(
          controller: scroller,
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverToBoxAdapter(child: StoriesBar(key: stories)),
            SliverToBoxAdapter(
              child: InkWell(
                onTap: compose,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                  child: Row(children: [
                    if (session.me != null) Avatar(session.me!, size: 40),
                    const SizedBox(width: 12),
                    const Expanded(child: Text('What’s happening on Lune?', style: TextStyle(color: Lune.faint, fontSize: 16))),
                    const Icon(Icons.image_outlined, color: Lune.c300),
                  ]),
                ),
              ),
            ),
            const SliverToBoxAdapter(child: Divider()),
            if (loading)
              const SliverFillRemaining(child: Center(child: CircularProgressIndicator()))
            else if (error != null && shown.isEmpty)
              SliverFillRemaining(child: EmptyState(icon: Icons.cloud_off, title: 'Feed couldn’t load', message: error, action: FilledButton(onPressed: load, child: const Text('Retry'))))
            else if (shown.isEmpty)
              SliverFillRemaining(
                child: EmptyState(
                  icon: Icons.nightlight_round,
                  title: followingOnly ? 'Nothing from people you follow yet' : 'It’s quiet up here',
                  message: followingOnly ? 'Follow a few members and their posts show up here.' : 'Be the first to post something.',
                ),
              )
            else
              SliverList.separated(
                itemCount: shown.length + (hasMore ? 1 : 0),
                separatorBuilder: (_, __) => const Divider(),
                itemBuilder: (_, i) => i == shown.length
                    ? const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator()))
                    : PostCard(key: ValueKey(shown[i].id), post: shown[i], onDeleted: () => setState(() => posts.removeWhere((p) => p.id == shown[i].id))),
              ),
            const SliverToBoxAdapter(child: SizedBox(height: 90)),
          ],
        ),
      ),
    );
  }
}
