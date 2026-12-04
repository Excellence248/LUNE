import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import 'chat.dart';
import 'search.dart';

/// Your chats, WhatsApp style: All / Unread / Starred / Archived, pinned chats first.
class ChatsScreen extends StatefulWidget {
  const ChatsScreen({super.key, this.onChanged});
  final VoidCallback? onChanged;
  @override
  State<ChatsScreen> createState() => ChatsScreenState();
}

class ChatsScreenState extends State<ChatsScreen> {
  List<Conversation> chats = [];
  List<Json>? starred;
  bool loading = true;
  String? error;
  String filter = 'all';
  Timer? timer;

  @override
  void initState() {
    super.initState();
    load();
    timer = Timer.periodic(const Duration(seconds: 15), (_) => load());
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  Future<void> load() async {
    try {
      final data = asJson(await api.get('/api/messages'));
      if (!mounted) return;
      setState(() { chats = asJsonList(data['items']).map(Conversation.new).toList(); loading = false; error = null; });
      widget.onChanged?.call();
    } catch (e) {
      if (mounted) setState(() { loading = false; error = e is ApiError ? e.message : 'Chats couldn’t load.'; });
    }
  }

  Future<void> loadStarred() async {
    try {
      final data = asJson(await api.get('/api/messages/starred'));
      if (mounted) setState(() => starred = asJsonList(data['items']));
    } catch (_) {
      if (mounted) setState(() => starred = []);
    }
  }

  Future<void> open(Author peer) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(peer: peer)));
    load();
  }

  @override
  Widget build(BuildContext context) {
    final me = context.watch<Session>().me;
    final archivedCount = chats.where((c) => c.archived).length;
    final shown = filter == 'archived' ? chats.where((c) => c.archived).toList() : chats.where((c) => !c.archived && (filter != 'unread' || c.unread > 0)).toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Messages'),
        actions: [IconButton(tooltip: 'New chat', icon: const Icon(Icons.edit_square), onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SearchScreen())))],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(48),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: Row(children: [
              for (final (value, label) in [('all', 'All'), ('unread', 'Unread'), ('starred', 'Starred'), if (archivedCount > 0 || filter == 'archived') ('archived', 'Archived $archivedCount')])
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(label),
                    selected: filter == value,
                    onSelected: (_) {
                      setState(() => filter = value);
                      if (value == 'starred') loadStarred();
                    },
                  ),
                ),
            ]),
          ),
        ),
      ),
      body: RefreshIndicator(
        onRefresh: load,
        child: filter == 'starred'
            ? _starredList(me?.id)
            : loading
                ? const Center(child: CircularProgressIndicator())
                : shown.isEmpty
                    ? ListView(children: [
                        SizedBox(height: 420, child: EmptyState(icon: Icons.forum_outlined, title: error ?? (filter == 'unread' ? 'You’re all caught up ✨' : filter == 'archived' ? 'No archived chats' : 'No chats yet'),
                            message: error == null && filter == 'all' ? 'Find someone with the pencil button, or open a profile and tap Message.' : null)),
                      ])
                    : ListView.builder(
                        itemCount: shown.length,
                        itemBuilder: (_, i) {
                          final c = shown[i];
                          final mine = c.lastSenderId == me?.id;
                          return ListTile(
                            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
                            leading: Avatar(c.peer, size: 52),
                            title: Row(children: [
                              Expanded(child: Text(c.peer.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600))),
                              if (c.muted) const Padding(padding: EdgeInsets.only(left: 4), child: Icon(Icons.notifications_off_outlined, size: 15, color: Lune.faint)),
                              if (c.pinned) const Padding(padding: EdgeInsets.only(left: 4), child: Icon(Icons.push_pin, size: 15, color: Lune.faint)),
                              const SizedBox(width: 6),
                              Text(listTime(c.lastAt), style: TextStyle(fontSize: 12, color: c.unread > 0 ? Lune.c300 : Lune.faint)),
                            ]),
                            subtitle: Row(children: [
                              if (mine) Icon(c.lastRead ? Icons.done_all : Icons.done, size: 16, color: c.lastRead ? Lune.sky : Lune.faint),
                              if (mine) const SizedBox(width: 3),
                              Expanded(child: Text(c.lastContent, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.unread > 0 ? Colors.white : Lune.muted))),
                              if (c.unread > 0)
                                Container(
                                  margin: const EdgeInsets.only(left: 6),
                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                  decoration: BoxDecoration(color: Lune.c500, borderRadius: BorderRadius.circular(12)),
                                  child: Text(c.unread > 99 ? '99+' : '${c.unread}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                                ),
                            ]),
                            onTap: () => open(c.peer),
                          );
                        },
                      ),
      ),
    );
  }

  Widget _starredList(String? myId) {
    final items = starred;
    if (items == null) return const Center(child: CircularProgressIndicator());
    if (items.isEmpty) {
      return ListView(children: const [SizedBox(height: 420, child: EmptyState(icon: Icons.star_border, title: 'No starred messages', message: 'Hold a message and tap Star to keep it here.'))]);
    }
    return ListView.separated(
      itemCount: items.length,
      separatorBuilder: (_, __) => const Divider(),
      itemBuilder: (_, i) {
        final item = items[i];
        final peer = Author({...item, 'id': item['peer_id']});
        return ListTile(
          leading: Avatar(peer, size: 42),
          title: Text(item['sender_id'] == myId ? 'You → ${peer.name}' : peer.name, style: const TextStyle(fontWeight: FontWeight.w600)),
          subtitle: Text('⭐ ${item['content']}', maxLines: 2, overflow: TextOverflow.ellipsis),
          trailing: Text(listTime(DateTime.tryParse('${item['created_at']}')?.toLocal() ?? DateTime.now()), style: const TextStyle(color: Lune.faint, fontSize: 12)),
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(peer: peer, jumpTo: '${item['id']}'))),
        );
      },
    );
  }
}
