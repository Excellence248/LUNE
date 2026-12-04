import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import '../widgets/post_card.dart';
import 'profile.dart';

/// Find people (and posts by text or #hashtag). With nothing typed: people to follow.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, this.initial = '', this.isTab = false});
  final String initial;
  final bool isTab;
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  late final box = TextEditingController(text: widget.initial);
  List<Author> people = [];
  List<Post> posts = [];
  bool loading = false;
  Timer? debounce;

  @override
  void initState() {
    super.initState();
    run(widget.initial);
  }

  @override
  void dispose() {
    debounce?.cancel();
    box.dispose();
    super.dispose();
  }

  void changed(String value) {
    debounce?.cancel();
    debounce = Timer(const Duration(milliseconds: 300), () => run(value));
  }

  Future<void> run(String value) async {
    final q = value.trim();
    setState(() => loading = true);
    try {
      final results = await Future.wait([
        q.startsWith('#') ? Future.value(<dynamic>[]) : api.get('/api/profiles', query: q.isEmpty ? {'limit': 20} : {'q': q}),
        q.replaceFirst(RegExp(r'^[#@]'), '').length >= 2 ? api.get('/api/search', query: {'q': q}) : Future.value(<String, dynamic>{}),
      ]);
      if (!mounted || box.text.trim() != q) return;
      setState(() {
        people = asJsonList(results[0]).map(Author.new).toList();
        posts = asJsonList(asJson(results[1])['posts']).map(Post.new).toList();
        loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          automaticallyImplyLeading: !widget.isTab,
          titleSpacing: widget.isTab ? 14 : 0,
          title: TextField(controller: box, onChanged: changed, textInputAction: TextInputAction.search, decoration: const InputDecoration(hintText: 'Search people, posts, #tags', prefixIcon: Icon(Icons.search), isDense: true)),
        ),
        body: ListView(children: [
          if (loading) const LinearProgressIndicator(minHeight: 2),
          if (people.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 6), child: Text(box.text.trim().isEmpty ? 'Who to follow' : 'People', style: const TextStyle(fontWeight: FontWeight.w700, color: Lune.c200))),
          for (final person in people)
            ListTile(
              leading: Avatar(person, size: 44),
              title: Text(person.name),
              subtitle: Text('@${person.username}', style: const TextStyle(color: Lune.faint)),
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(username: person.username))),
            ),
          if (posts.isNotEmpty) ...[
            const Padding(padding: EdgeInsets.fromLTRB(16, 18, 16, 6), child: Text('Posts', style: TextStyle(fontWeight: FontWeight.w700, color: Lune.c200))),
            for (final post in posts) ...[PostCard(key: ValueKey(post.id), post: post), const Divider()],
          ],
          if (!loading && people.isEmpty && posts.isEmpty && box.text.trim().isNotEmpty)
            const Padding(padding: EdgeInsets.all(32), child: Center(child: Text('No results.', style: TextStyle(color: Lune.muted)))),
        ]),
      );
}
