import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import '../widgets/post_card.dart';
import 'chat.dart';
import 'settings.dart';

/// A member's profile: banner, picture, name, bio, counts, follow / message, and their posts.
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key, required this.username, this.isTab = false});
  final String username;
  final bool isTab;
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  Profile? profile;
  List<Post> posts = [];
  bool loading = true;
  String? error;
  String kind = 'posts';

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(ProfileScreen old) {
    super.didUpdateWidget(old);
    if (old.username != widget.username) load();
  }

  Future<void> load() async {
    try {
      final name = Uri.encodeComponent(widget.username);
      final results = await Future.wait([api.get('/api/profiles/$name'), api.get('/api/profiles/$name/activity', query: {'kind': kind, 'limit': 50})]);
      if (!mounted) return;
      setState(() {
        profile = Profile(asJson(results[0]));
        posts = asJsonList(asJson(results[1])['items']).map(Post.new).toList();
        loading = false;
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() { loading = false; error = e is ApiError ? e.message : 'This profile couldn’t load.'; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final p = profile;
    final mine = p != null && p.id == session.me?.id;
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !widget.isTab,
        title: Text(p == null ? '' : p.name),
        actions: [if (mine) IconButton(tooltip: 'Settings', icon: const Icon(Icons.settings_outlined), onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SettingsScreen())))],
      ),
      body: p == null
          ? (loading ? const Center(child: CircularProgressIndicator()) : EmptyState(icon: Icons.person_off_outlined, title: 'Profile not found', message: error))
          : RefreshIndicator(
              onRefresh: load,
              child: ListView(children: [
                Stack(clipBehavior: Clip.none, children: [
                  SizedBox(
                    height: 130,
                    width: double.infinity,
                    child: p.coverUrl.isNotEmpty ? NetImage(p.coverUrl) : Container(decoration: const BoxDecoration(gradient: LinearGradient(colors: [Lune.c700, Lune.c950]))),
                  ),
                  Positioned(left: 16, bottom: -36, child: Avatar(p, size: 80, ring: Lune.background)),
                ]),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    if (mine)
                      OutlinedButton(onPressed: () async {
                        final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => EditProfileScreen(profile: p)));
                        if (saved == true) { await session.refresh(); load(); }
                      }, child: const Text('Edit profile'))
                    else ...[
                      IconButton.outlined(tooltip: 'Message', onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(peer: p))), icon: const Icon(Icons.mail_outline)),
                      const SizedBox(width: 8),
                      session.following.contains(p.id)
                          ? OutlinedButton(onPressed: () => attempt(context, () => session.setFollowing(p.id, false)), child: const Text('Following'))
                          : FilledButton(onPressed: () => attempt(context, () => session.setFollowing(p.id, true)), child: const Text('Follow')),
                    ],
                  ]),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(p.name, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                    Text('@${p.username}', style: const TextStyle(color: Lune.faint)),
                    if (p.bio.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: RichBody(p.bio)),
                    if (p.j['created_at'] != null) Padding(padding: const EdgeInsets.only(top: 8), child: Row(children: [
                      const Icon(Icons.calendar_month_outlined, size: 15, color: Lune.faint),
                      const SizedBox(width: 6),
                      Text('Joined ${dayLabel(DateTime.parse('${p.j['created_at']}').toLocal()).replaceAll(RegExp(r'^\w+, '), '')}', style: const TextStyle(color: Lune.faint)),
                    ])),
                    const SizedBox(height: 10),
                    Wrap(spacing: 18, children: [
                      for (final (key, label) in [('following', 'Following'), ('followers', 'Followers'), ('posts', 'Posts')])
                        Text.rich(TextSpan(children: [TextSpan(text: compact(p.stat(key)), style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: ' $label', style: const TextStyle(color: Lune.muted))])),
                    ]),
                  ]),
                ),
                const SizedBox(height: 8),
                Row(children: [
                  for (final (value, label) in [('posts', 'Posts'), ('media', 'Media'), ('reposts', 'Reposts')])
                    Expanded(
                      child: InkWell(
                        onTap: () { setState(() { kind = value; loading = true; }); load(); },
                        child: Container(
                          height: 46,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: kind == value ? Lune.c400 : Lune.outline, width: kind == value ? 2.5 : 1))),
                          child: Text(label, style: TextStyle(fontWeight: FontWeight.w600, color: kind == value ? Colors.white : Lune.muted)),
                        ),
                      ),
                    ),
                ]),
                if (loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
                if (!loading && posts.isEmpty) const Padding(padding: EdgeInsets.all(32), child: Center(child: Text('Nothing here yet.', style: TextStyle(color: Lune.muted)))),
                for (final post in posts) ...[PostCard(key: ValueKey(post.id), post: post, onDeleted: () => setState(() => posts.remove(post))), const Divider()],
                const SizedBox(height: 80),
              ]),
            ),
    );
  }
}

class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key, required this.profile});
  final Profile profile;
  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  late final name = TextEditingController(text: widget.profile.displayName);
  late final bio = TextEditingController(text: widget.profile.bio);
  String? avatar;
  bool saving = false;

  Future<void> pickAvatar() async {
    final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 800, maxHeight: 800, imageQuality: 85);
    if (file == null || !mounted) return;
    await attempt(context, () async {
      final url = await api.uploadMedia(await file.readAsBytes(), file.mimeType ?? 'image/jpeg');
      setState(() => avatar = url);
    });
  }

  Future<void> save() async {
    setState(() => saving = true);
    final ok = await attempt(context, () => api.patch('/api/me', {'display_name': name.text.trim(), 'bio': bio.text.trim(), if (avatar != null) 'avatar_url': avatar}), success: 'Profile saved');
    if (!mounted) return;
    setState(() => saving = false);
    if (ok) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Edit profile'), actions: [
          Padding(padding: const EdgeInsets.only(right: 10), child: FilledButton(onPressed: saving ? null : save, child: const Text('Save'))),
        ]),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Center(
            child: GestureDetector(
              onTap: pickAvatar,
              child: Stack(children: [
                Avatar(Author({...widget.profile.j, if (avatar != null) 'avatar_url': avatar}), size: 96),
                const Positioned(right: 0, bottom: 0, child: CircleAvatar(radius: 16, backgroundColor: Lune.c500, child: Icon(Icons.photo_camera, size: 16, color: Colors.white))),
              ]),
            ),
          ),
          const SizedBox(height: 20),
          TextField(controller: name, maxLength: 50, decoration: const InputDecoration(labelText: 'Name')),
          const SizedBox(height: 12),
          TextField(controller: bio, maxLength: 160, maxLines: 4, minLines: 2, decoration: const InputDecoration(labelText: 'Bio')),
        ]),
      );
}
