import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../core/theme.dart';
import 'common.dart';

/// Pick up to 5 people (your recent chats first, or anyone you search for), then `send` to their IDs.
/// Used to send a post into chats and to forward a message.
class ShareSheet extends StatefulWidget {
  const ShareSheet({super.key, required this.title, required this.send});
  final String title;
  final Future<int> Function(List<String> ids) send;

  static Future<void> show(BuildContext context, {required String title, required Future<int> Function(List<String> ids) send}) =>
      showModalBottomSheet(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => ShareSheet(title: title, send: send));

  @override
  State<ShareSheet> createState() => _ShareSheetState();
}

class _ShareSheetState extends State<ShareSheet> {
  List<Author>? recent;
  List<Author> results = [];
  final chosen = <String, Author>{};
  String query = '';
  Timer? debounce;
  bool sending = false;

  @override
  void initState() {
    super.initState();
    api.get('/api/messages').then((data) {
      if (mounted) setState(() => recent = asJsonList(asJson(data)['items']).map((j) => Conversation(j).peer).toList());
    }).catchError((_) { if (mounted) setState(() => recent = []); });
  }

  @override
  void dispose() {
    debounce?.cancel();
    super.dispose();
  }

  void search(String value) {
    setState(() => query = value.trim().replaceFirst('@', ''));
    debounce?.cancel();
    if (query.isEmpty) return;
    debounce = Timer(const Duration(milliseconds: 250), () async {
      try {
        final data = await api.get('/api/profiles', query: {'q': query});
        if (mounted) setState(() => results = asJsonList(data).map(Author.new).toList());
      } catch (_) {}
    });
  }

  Future<void> send() async {
    if (chosen.isEmpty || sending) return;
    setState(() => sending = true);
    try {
      final count = await widget.send(chosen.keys.toList());
      if (!mounted) return;
      Navigator.pop(context);
      toast(context, count > 0 ? 'Sent to $count ${count == 1 ? 'chat' : 'chats'}' : 'It couldn’t be sent.', error: count == 0);
    } catch (e) {
      if (mounted) toast(context, e is ApiError ? e.message : 'It couldn’t be sent.', error: true);
    } finally {
      if (mounted) setState(() => sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = query.isEmpty ? (recent ?? []) : results;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.7,
        child: Column(children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 4), child: Row(children: [Text(widget.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)), const Spacer(), const Text('Up to 5', style: TextStyle(color: Lune.faint))])),
          Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8), child: TextField(onChanged: search, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search people'))),
          Expanded(
            child: recent == null && query.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : list.isEmpty
                    ? Center(child: Text(query.isEmpty ? 'No chats yet. Search for someone.' : 'No one matches “$query”.', style: const TextStyle(color: Lune.muted)))
                    : ListView.builder(
                        itemCount: list.length,
                        itemBuilder: (_, i) {
                          final person = list[i];
                          final picked = chosen.containsKey(person.id);
                          return CheckboxListTile(
                            value: picked,
                            onChanged: (_) => setState(() {
                              if (picked) {
                                chosen.remove(person.id);
                              } else if (chosen.length < 5) {
                                chosen[person.id] = person;
                              }
                            }),
                            secondary: Avatar(person, size: 40),
                            title: Text(person.name),
                            subtitle: Text('@${person.username}', style: const TextStyle(color: Lune.faint)),
                          );
                        },
                      ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: chosen.isEmpty || sending ? null : send,
                  child: sending ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Text(chosen.isEmpty ? 'Choose someone' : 'Send to ${chosen.length}'),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
