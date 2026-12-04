import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:record/record.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../services/calls.dart';
import '../widgets/common.dart';
import '../widgets/post_card.dart' show confirm;
import '../widgets/share_sheet.dart';
import '../widgets/voice.dart';
import 'profile.dart';

const _quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥'];

/// One chat: messages (text, pictures, voice), reactions, replies, edit, star, forward, delete, typing,
/// online / last seen, pin / mute / archive, search, and voice / video calls.
class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.peer, this.jumpTo});
  final Author peer;
  final String? jumpTo;
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> with WidgetsBindingObserver {
  List<Message> messages = [];
  Json features = {};
  Json? presence;
  Set<String> starred = {};
  Json? settings;
  bool blocked = false;
  bool loading = true;
  String? error;
  String? version;
  Message? replyTo;
  Message? editing;
  String? flash;
  Timer? timer;
  DateTime lastActivity = DateTime.now();
  final keys = <String, GlobalKey>{};
  final box = TextEditingController();
  final focus = FocusNode();
  bool sending = false;
  DateTime? typingSent;

  // Voice recording.
  final recorder = AudioRecorder();
  bool recording = false;
  DateTime? recordStart;
  final levels = <int>[];
  StreamSubscription<Amplitude>? levelSub;
  Timer? recordTick;

  String get peerId => widget.peer.id;
  String? get myId => context.read<Session>().me?.id;
  bool get extras => features['edits'] == true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    box.addListener(() => setState(() {}));
    load();
    schedule();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    recordTick?.cancel();
    levelSub?.cancel();
    recorder.dispose();
    if (typingSent != null) unawaited(api.post('/api/messages/$peerId/typing', {'typing': false}).catchError((_) => null));
    box.dispose();
    focus.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) load();
  }

  // Every 4 seconds while the chat is active, every 8 once it has been quiet for 2 minutes.
  void schedule() {
    timer?.cancel();
    final quiet = DateTime.now().difference(lastActivity) > const Duration(minutes: 2);
    timer = Timer(Duration(seconds: quiet ? 8 : 4), () async {
      await load();
      if (mounted) schedule();
    });
  }

  Future<void> load() async {
    try {
      final data = asJson(await api.get('/api/messages/$peerId', query: version == null ? null : {'v': version}));
      if (data['v'] is String) version = data['v'] as String;
      if (data['unchanged'] == true || !mounted) return;
      final next = asJsonList(data['messages']).map(Message.new).toList();
      if (next.isNotEmpty && next.last.createdAt.isAfter(lastActivity)) lastActivity = next.last.createdAt;
      final p = data['presence'] is Map ? asJson(data['presence']) : null;
      if (p?['typing'] == true) lastActivity = DateTime.now();
      setState(() {
        messages = next;
        features = asJson(data['features']);
        presence = p;
        starred = (data['starredIds'] is List ? (data['starredIds'] as List).cast<String>() : <String>[]).toSet();
        settings = data['settings'] is Map ? asJson(data['settings']) : null;
        blocked = asJson(data['member'])['blocked'] == true;
        loading = false;
        error = null;
      });
      if (widget.jumpTo != null && flash == null) WidgetsBinding.instance.addPostFrameCallback((_) => jump(widget.jumpTo!));
    } catch (e) {
      if (mounted) setState(() { loading = false; error = e is ApiError ? e.message : 'This chat couldn’t load. Check your connection.'; });
    }
  }

  void jump(String id) {
    final ctx = keys[id]?.currentContext;
    if (ctx == null) {
      toast(context, 'That message is further back than this chat has loaded.', error: true);
      return;
    }
    Scrollable.ensureVisible(ctx, alignment: 0.5, duration: const Duration(milliseconds: 300));
    setState(() => flash = id);
    Timer(const Duration(milliseconds: 1600), () { if (mounted && flash == id) setState(() => flash = ''); });
  }

  void signalTyping(bool typing) {
    if (!extras) return;
    final now = DateTime.now();
    if (typing && typingSent != null && now.difference(typingSent!) < const Duration(seconds: 4)) return;
    if (!typing && typingSent == null) return;
    typingSent = typing ? now : null;
    unawaited(api.post('/api/messages/$peerId/typing', {'typing': typing}).catchError((_) => null));
  }

  void appendSent(Json data) {
    final sent = Message(data);
    lastActivity = DateTime.now();
    version = null;
    setState(() { messages = [...messages.where((m) => m.id != sent.id), sent]; replyTo = null; });
  }

  Future<void> send() async {
    final text = box.text.trim();
    if (text.isEmpty || sending) return;
    setState(() => sending = true);
    signalTyping(false);
    try {
      if (editing != null) {
        final updated = asJson(await api.patch('/api/message/${editing!.id}', {'content': text}));
        setState(() { messages = [for (final m in messages) m.id == editing!.id ? Message({...m.j, ...updated}) : m]; editing = null; });
        version = null;
      } else {
        appendSent(asJson(await api.post('/api/messages/$peerId', {'content': text, if (replyTo != null) 'reply_to': replyTo!.id})));
      }
      box.clear();
    } catch (e) {
      if (mounted) toast(context, e is ApiError ? e.message : 'Your message couldn’t be sent.', error: true);
    } finally {
      if (mounted) setState(() => sending = false);
    }
  }

  Future<void> sendPicture() async {
    final file = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 2048, maxHeight: 2048, imageQuality: 85);
    if (file == null || !mounted) return;
    final caption = box.text.trim();
    setState(() => sending = true);
    await attempt(context, () async {
      final data = await api.upload('/api/messages/$peerId/image', await file.readAsBytes(), file.mimeType ?? 'image/jpeg', headers: {
        if (caption.isNotEmpty) 'X-Caption': Uri.encodeComponent(caption),
        if (replyTo != null) 'X-Reply-To': replyTo!.id,
      });
      box.clear();
      appendSent(asJson(data));
    });
    if (mounted) setState(() => sending = false);
  }

  Future<void> startRecording() async {
    if (!await recorder.hasPermission()) {
      if (mounted) toast(context, 'Allow the microphone to send voice messages.', error: true);
      return;
    }
    final dir = await getTemporaryDirectory();
    final path = '${dir.path}/voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
    await recorder.start(const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 64000, sampleRate: 44100, numChannels: 1), path: path);
    levels.clear();
    levelSub = recorder.onAmplitudeChanged(const Duration(milliseconds: 100)).listen((a) {
      // dBFS (-60…0) to 0–100 for the waveform.
      levels.add(((a.current + 60).clamp(0, 60) / 60 * 100).round());
    });
    HapticFeedback.mediumImpact();
    setState(() { recording = true; recordStart = DateTime.now(); });
    recordTick = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (!mounted) return;
      setState(() {});
      if (DateTime.now().difference(recordStart!) >= const Duration(minutes: 2)) stopRecording(send: true);
    });
  }

  Future<void> stopRecording({required bool send}) async {
    recordTick?.cancel();
    await levelSub?.cancel();
    final path = await recorder.stop();
    final elapsed = DateTime.now().difference(recordStart ?? DateTime.now());
    setState(() => recording = false);
    if (!send || path == null) return;
    if (elapsed < const Duration(milliseconds: 700)) {
      if (mounted) toast(context, 'Too short. Keep the mic going a little longer.', error: true);
      return;
    }
    // About 48 bars for the waveform, from the loudness sampled while recording.
    final peaks = <int>[];
    const bars = 48;
    if (levels.isNotEmpty) {
      for (var i = 0; i < bars; i++) {
        final from = (i * levels.length / bars).floor();
        final to = ((i + 1) * levels.length / bars).ceil().clamp(from + 1, levels.length);
        peaks.add(levels.sublist(from, to).reduce((a, b) => a > b ? a : b));
      }
    }
    setState(() => sending = true);
    if (mounted) {
      await attempt(context, () async {
        final bytes = await File(path).readAsBytes();
        final data = await api.upload('/api/messages/$peerId/voice', bytes, 'audio/mp4', headers: {
          'X-Duration-Ms': '${elapsed.inMilliseconds.clamp(500, 120000)}',
          'X-Peaks': peaks.join(','),
          if (replyTo != null) 'X-Reply-To': replyTo!.id,
        });
        appendSent(asJson(data));
      });
    }
    try { File(path).deleteSync(); } catch (_) {}
    if (mounted) setState(() => sending = false);
  }

  Future<void> react(Message m, String emoji) async {
    await attempt(context, () async {
      final res = asJson(await api.post('/api/message/${m.id}/react', {'emoji': emoji}));
      version = null;
      setState(() => messages = [for (final x in messages) x.id == m.id ? Message({...x.j, 'reactions': res['reactions']}) : x]);
    });
  }

  Future<void> toggleStar(Message m) async {
    final next = !starred.contains(m.id);
    await attempt(context, () async {
      await api.post('/api/message/${m.id}/star', {'active': next});
      version = null;
      setState(() => next ? starred.add(m.id) : starred.remove(m.id));
    }, success: next ? 'Starred' : 'Unstarred');
  }

  Future<void> delete(Message m) async {
    if (!await confirm(context, 'Delete this message?', 'It’s deleted for everyone in this chat. This can’t be undone.', 'Delete')) return;
    if (!mounted) return;
    await attempt(context, () async {
      await api.delete('/api/message/${m.id}');
      version = null;
      setState(() => messages = [for (final x in messages) x.id == m.id ? Message({...x.j, 'deleted': true, 'content': '', 'image_id': null, 'reactions': []}) : x]);
    });
  }

  Future<void> messageMenu(Message m) async {
    if (m.deleted) return;
    HapticFeedback.selectionClick();
    final mine = m.senderId == myId;
    final canEdit = extras && mine && m.kind == 'text' && DateTime.now().difference(m.createdAt) < const Duration(minutes: 15);
    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (features['reactions'] == true)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 14, 8, 6),
              child: Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                for (final e in _quickReactions)
                  InkWell(customBorder: const CircleBorder(), onTap: () => Navigator.pop(context, 'react:$e'), child: Padding(padding: const EdgeInsets.all(6), child: Text(e, style: const TextStyle(fontSize: 28)))),
              ]),
            ),
          if (features['replies'] == true) ListTile(leading: const Icon(Icons.reply), title: const Text('Reply'), onTap: () => Navigator.pop(context, 'reply')),
          if (m.content.isNotEmpty && m.kind != 'voice') ListTile(leading: const Icon(Icons.copy), title: const Text('Copy'), onTap: () => Navigator.pop(context, 'copy')),
          if (extras) ListTile(leading: Icon(starred.contains(m.id) ? Icons.star : Icons.star_border), title: Text(starred.contains(m.id) ? 'Unstar' : 'Star'), onTap: () => Navigator.pop(context, 'star')),
          if (extras && m.kind != 'voice') ListTile(leading: const Icon(Icons.forward), title: const Text('Forward'), onTap: () => Navigator.pop(context, 'forward')),
          if (canEdit) ListTile(leading: const Icon(Icons.edit_outlined), title: const Text('Edit'), onTap: () => Navigator.pop(context, 'edit')),
          if (mine && features['deletes'] == true) ListTile(leading: const Icon(Icons.delete_outline, color: Colors.redAccent), title: const Text('Delete for everyone', style: TextStyle(color: Colors.redAccent)), onTap: () => Navigator.pop(context, 'delete')),
        ]),
      ),
    );
    if (!mounted || choice == null) return;
    if (choice.startsWith('react:')) return react(m, choice.substring(6));
    switch (choice) {
      case 'reply':
        setState(() { replyTo = m; editing = null; });
        focus.requestFocus();
      case 'copy':
        await Clipboard.setData(ClipboardData(text: m.content));
        if (mounted) toast(context, 'Copied');
      case 'star':
        await toggleStar(m);
      case 'forward':
        await ShareSheet.show(context, title: 'Forward to…', send: (ids) async => (asJson(await api.post('/api/message/${m.id}/forward', {'to': ids}))['sent'] as num).toInt());
      case 'edit':
        setState(() { editing = m; replyTo = null; box.text = m.content; });
        focus.requestFocus();
      case 'delete':
        await delete(m);
    }
  }

  Future<void> changeSettings(Map<String, Object> change, String done) => attempt(context, () async {
        final res = asJson(await api.post('/api/messages/$peerId/settings', change));
        version = null;
        if (mounted) setState(() => settings = res);
      }, success: done);

  Future<void> search() async {
    final term = await showDialog<String>(context: context, builder: (context) {
      final field = TextEditingController();
      return AlertDialog(
        title: const Text('Search this chat'),
        content: TextField(controller: field, autofocus: true, onSubmitted: (v) => Navigator.pop(context, v), decoration: const InputDecoration(hintText: 'Words to find')),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')), TextButton(onPressed: () => Navigator.pop(context, field.text), child: const Text('Search'))],
      );
    });
    if (term == null || term.trim().length < 2 || !mounted) return;
    try {
      final items = asJsonList(asJson(await api.get('/api/messages/$peerId/search', query: {'q': term.trim()}))['items']);
      if (!mounted) return;
      final id = await showModalBottomSheet<String>(
        context: context,
        showDragHandle: true,
        builder: (context) => SafeArea(
          child: items.isEmpty
              ? const Padding(padding: EdgeInsets.all(24), child: Text('No messages match.'))
              : ListView(shrinkWrap: true, children: [
                  for (final m in items)
                    ListTile(
                      title: Text('${m['content']}', maxLines: 2, overflow: TextOverflow.ellipsis),
                      subtitle: Text('${m['sender_id'] == myId ? 'You' : widget.peer.name} · ${dayLabel(DateTime.parse('${m['created_at']}').toLocal())}', style: const TextStyle(color: Lune.faint)),
                      onTap: () => Navigator.pop(context, '${m['id']}'),
                    ),
                ]),
        ),
      );
      if (id != null && mounted) jump(id);
    } catch (e) {
      if (mounted) toast(context, e is ApiError ? e.message : 'Search failed.', error: true);
    }
  }

  String get status {
    final p = presence;
    if (p == null) return '@${widget.peer.username}';
    if (p['typing'] == true) return 'typing…';
    if (p['online'] == true) return 'online';
    final seen = DateTime.tryParse('${p['last_seen_at']}');
    return seen != null ? lastSeen(seen.toLocal()) : '@${widget.peer.username}';
  }

  @override
  Widget build(BuildContext context) {
    final me = myId;
    final calls = context.watch<CallService>();
    final s = settings;
    final reversed = messages.reversed.toList();
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: InkWell(
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(username: widget.peer.username))),
          child: Row(children: [
            Avatar(widget.peer, size: 38),
            const SizedBox(width: 10),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(widget.peer.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w700)),
              Text(status, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: presence?['typing'] == true || presence?['online'] == true ? Lune.c300 : Lune.faint, fontWeight: FontWeight.w400)),
            ])),
          ]),
        ),
        actions: [
          IconButton(tooltip: 'Voice call', icon: const Icon(Icons.call_outlined), onPressed: blocked || calls.busy ? null : () => calls.start(context, widget.peer, 'audio')),
          IconButton(tooltip: 'Video call', icon: const Icon(Icons.videocam_outlined), onPressed: blocked || calls.busy ? null : () => calls.start(context, widget.peer, 'video')),
          PopupMenuButton<String>(
            tooltip: 'Chat options',
            onSelected: (v) {
              switch (v) {
                case 'search': search();
                case 'pin': changeSettings({'pinned': !(s?['pinned'] == true)}, s?['pinned'] == true ? 'Chat unpinned' : 'Chat pinned to the top');
                case 'unmute': changeSettings({'muted_hours': 0}, 'Notifications back on for this chat');
                case 'mute8': changeSettings({'muted_hours': 8}, 'Muted for 8 hours');
                case 'mute168': changeSettings({'muted_hours': 168}, 'Muted for 1 week');
                case 'mute-1': changeSettings({'muted_hours': -1}, 'Muted');
                case 'archive': changeSettings({'archived': !(s?['archived'] == true)}, s?['archived'] == true ? 'Chat moved back to your list' : 'Chat archived');
              }
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'search', child: Text('Search in chat')),
              if (s != null) ...[
                PopupMenuItem(value: 'pin', child: Text(s['pinned'] == true ? 'Unpin chat' : 'Pin chat')),
                if (s['muted'] == true) const PopupMenuItem(value: 'unmute', child: Text('Unmute'))
                else ...const [PopupMenuItem(value: 'mute8', child: Text('Mute for 8 hours')), PopupMenuItem(value: 'mute168', child: Text('Mute for 1 week')), PopupMenuItem(value: 'mute-1', child: Text('Mute always'))],
                PopupMenuItem(value: 'archive', child: Text(s['archived'] == true ? 'Unarchive chat' : 'Archive chat')),
              ],
            ],
          ),
        ],
      ),
      body: Container(
        decoration: const BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF140B26), Lune.background])),
        child: Column(children: [
          Expanded(
            child: loading
                ? const Center(child: CircularProgressIndicator())
                : messages.isEmpty
                    ? EmptyState(icon: Icons.waving_hand_outlined, title: error ?? 'No messages yet', message: error == null ? 'Say hi to ${widget.peer.name} 👋' : null)
                    : ListView.builder(
                        reverse: true,
                        scrollCacheExtent: const ScrollCacheExtent.pixels(20000),
                        padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                        itemCount: reversed.length + (presence?['typing'] == true ? 1 : 0),
                        itemBuilder: (_, i) {
                          if (presence?['typing'] == true) {
                            if (i == 0) return const _TypingBubble();
                            i -= 1;
                          }
                          final m = reversed[i];
                          final older = i + 1 < reversed.length ? reversed[i + 1] : null;
                          final newDay = older == null || dayLabel(older.createdAt) != dayLabel(m.createdAt);
                          final key = keys.putIfAbsent(m.id, GlobalKey.new);
                          return Column(key: key, children: [
                            if (newDay) _DayPill(dayLabel(m.createdAt)),
                            _Bubble(
                              message: m,
                              mine: m.senderId == me,
                              starred: starred.contains(m.id),
                              flash: flash == m.id,
                              peerName: widget.peer.name,
                              myId: me,
                              onLongPress: () => messageMenu(m),
                              onSwipeReply: features['replies'] == true && !m.deleted ? () { setState(() { replyTo = m; editing = null; }); focus.requestFocus(); } : null,
                              onReact: (e) => react(m, e),
                              onJump: jump,
                            ),
                          ]);
                        },
                      ),
          ),
          if (blocked)
            const SafeArea(top: false, child: Padding(padding: EdgeInsets.all(16), child: Text('You can’t message this account.', style: TextStyle(color: Lune.muted))))
          else
            _composer(),
        ]),
      ),
    );
  }

  Widget _composer() {
    final bar = editing != null
        ? _ContextBar(icon: Icons.edit_outlined, title: 'Editing message', text: editing!.content, onClose: () => setState(() { editing = null; box.clear(); }))
        : replyTo != null
            ? _ContextBar(icon: Icons.reply, title: 'Replying to ${replyTo!.senderId == myId ? 'yourself' : widget.peer.name}', text: replyTo!.preview, onClose: () => setState(() => replyTo = null))
            : null;
    final hasText = box.text.trim().isNotEmpty;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (bar != null) bar,
          if (recording)
            Row(children: [
              IconButton(tooltip: 'Cancel recording', icon: const Icon(Icons.delete_outline, color: Colors.redAccent), onPressed: () => stopRecording(send: false)),
              const Icon(Icons.fiber_manual_record, color: Colors.redAccent, size: 14),
              const SizedBox(width: 8),
              Text(duration(DateTime.now().difference(recordStart ?? DateTime.now()).inMilliseconds), style: const TextStyle(fontSize: 16, fontFeatures: [FontFeature.tabularFigures()])),
              const Spacer(),
              const Text('Recording…', style: TextStyle(color: Lune.muted)),
              const SizedBox(width: 8),
              IconButton.filled(tooltip: 'Send voice message', onPressed: () => stopRecording(send: true), icon: const Icon(Icons.send)),
            ])
          else
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              if (features['images'] == true && editing == null)
                IconButton(tooltip: 'Send a picture', icon: const Icon(Icons.add_photo_alternate_outlined, color: Lune.c300), onPressed: sending ? null : sendPicture),
              Expanded(
                child: TextField(
                  controller: box,
                  focusNode: focus,
                  minLines: 1,
                  maxLines: 5,
                  maxLength: 2000,
                  textCapitalization: TextCapitalization.sentences,
                  onChanged: (v) { if (editing == null) signalTyping(v.trim().isNotEmpty); },
                  decoration: InputDecoration(hintText: editing != null ? 'Edit your message' : 'Message', counterText: '', border: OutlineInputBorder(borderRadius: BorderRadius.circular(26), borderSide: BorderSide.none)),
                ),
              ),
              const SizedBox(width: 6),
              if (hasText || editing != null)
                IconButton.filled(tooltip: editing != null ? 'Save edit' : 'Send', onPressed: sending ? null : send, icon: sending ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(editing != null ? Icons.check : Icons.send))
              else if (features['voice'] == true)
                IconButton.filled(tooltip: 'Record a voice message', onPressed: sending ? null : startRecording, icon: const Icon(Icons.mic)),
            ]),
        ]),
      ),
    );
  }
}

class _ContextBar extends StatelessWidget {
  const _ContextBar({required this.icon, required this.title, required this.text, required this.onClose});
  final IconData icon;
  final String title;
  final String text;
  final VoidCallback onClose;
  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.fromLTRB(12, 6, 4, 6),
        decoration: BoxDecoration(color: Lune.surfaceHigh, borderRadius: BorderRadius.circular(16), border: const Border(left: BorderSide(color: Lune.c300, width: 3))),
        child: Row(children: [
          Icon(icon, size: 18, color: Lune.c300),
          const SizedBox(width: 10),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: const TextStyle(color: Lune.c300, fontWeight: FontWeight.w600, fontSize: 13)),
            Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Lune.muted, fontSize: 13)),
          ])),
          IconButton(tooltip: 'Cancel', iconSize: 18, onPressed: onClose, icon: const Icon(Icons.close)),
        ]),
      );
}

class _DayPill extends StatelessWidget {
  const _DayPill(this.label);
  final String label;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Center(child: Container(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4), decoration: BoxDecoration(color: Lune.surfaceHigh, borderRadius: BorderRadius.circular(12)),
            child: Text(label, style: const TextStyle(fontSize: 12, color: Colors.white70)))),
      );
}

class _TypingBubble extends StatefulWidget {
  const _TypingBubble();
  @override
  State<_TypingBubble> createState() => _TypingBubbleState();
}

class _TypingBubbleState extends State<_TypingBubble> with SingleTickerProviderStateMixin {
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat();
  @override
  void dispose() {
    c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.centerLeft,
        child: Semantics(
          label: 'typing',
          child: Container(
            margin: const EdgeInsets.only(top: 6),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(color: Lune.bubbleIn, borderRadius: BorderRadius.circular(18)),
            child: AnimatedBuilder(
              animation: c,
              builder: (_, __) => Row(mainAxisSize: MainAxisSize.min, children: [
                for (var i = 0; i < 3; i++)
                  Container(margin: const EdgeInsets.symmetric(horizontal: 2), width: 7, height: 7,
                      decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.3 + 0.6 * (((c.value * 3 - i) % 3) < 1 ? 1 : 0)))),
              ]),
            ),
          ),
        ),
      );
}

class _Bubble extends StatefulWidget {
  const _Bubble({required this.message, required this.mine, required this.starred, required this.flash, required this.peerName, required this.myId,
      required this.onLongPress, required this.onSwipeReply, required this.onReact, required this.onJump});
  final Message message;
  final bool mine;
  final bool starred;
  final bool flash;
  final String peerName;
  final String? myId;
  final VoidCallback onLongPress;
  final VoidCallback? onSwipeReply;
  final void Function(String emoji) onReact;
  final void Function(String id) onJump;
  @override
  State<_Bubble> createState() => _BubbleState();
}

class _BubbleState extends State<_Bubble> {
  double drag = 0;

  @override
  Widget build(BuildContext context) {
    final m = widget.message;
    final mine = widget.mine;
    final meta = Row(mainAxisSize: MainAxisSize.min, children: [
      if (widget.starred) const Padding(padding: EdgeInsets.only(right: 3), child: Icon(Icons.star, size: 11, color: Colors.white70)),
      if (m.edited && !m.deleted) const Padding(padding: EdgeInsets.only(right: 4), child: Text('edited', style: TextStyle(fontSize: 11, color: Colors.white60))),
      Text(clock(m.createdAt), style: const TextStyle(fontSize: 11, color: Colors.white60)),
      if (mine && !m.deleted) Padding(padding: const EdgeInsets.only(left: 3), child: Icon(m.read ? Icons.done_all : Icons.done, size: 14, color: m.read ? Lune.sky : Colors.white60)),
    ]);

    final counts = <String, int>{};
    for (final r in m.reactions) {
      counts['${r['emoji']}'] = (counts['${r['emoji']}'] ?? 0) + 1;
    }

    Widget content;
    if (m.deleted) {
      content = Text('🚫 This message was deleted', style: TextStyle(fontStyle: FontStyle.italic, color: Colors.white.withValues(alpha: 0.6)));
    } else if (m.kind == 'voice' && m.voiceId != null) {
      content = VoiceBubble(voiceId: m.voiceId!, durationMs: m.durationMs, peaks: m.peaks, mine: mine);
    } else if (m.kind == 'image' && m.imageId != null) {
      final url = '/api/message-image/${m.imageId}';
      content = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        GestureDetector(onTap: () => PhotoViewer.open(context, [url]), child: ClipRRect(borderRadius: BorderRadius.circular(14), child: ConstrainedBox(constraints: const BoxConstraints(maxHeight: 320, maxWidth: 260), child: NetImage(url)))),
        if (m.content.isNotEmpty) Padding(padding: const EdgeInsets.fromLTRB(4, 6, 4, 0), child: RichBody(m.content)),
      ]);
    } else {
      content = RichBody(m.content, style: const TextStyle(fontSize: 15.5, height: 1.35, color: Colors.white));
    }

    final bubble = Container(
      constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.8),
      padding: EdgeInsets.fromLTRB(m.kind == 'image' && !m.deleted ? 4 : 12, 8, m.kind == 'image' && !m.deleted ? 4 : 12, 6),
      decoration: BoxDecoration(
        color: widget.flash ? Lune.c400 : (mine ? Lune.bubbleOut : Lune.bubbleIn),
        borderRadius: BorderRadius.only(topLeft: const Radius.circular(18), topRight: const Radius.circular(18), bottomLeft: Radius.circular(mine ? 18 : 4), bottomRight: Radius.circular(mine ? 4 : 18)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        if (m.forwarded && !m.deleted) const Padding(padding: EdgeInsets.only(bottom: 2), child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.forward, size: 13, color: Colors.white60), SizedBox(width: 3), Text('Forwarded', style: TextStyle(fontSize: 12, fontStyle: FontStyle.italic, color: Colors.white60))])),
        if (m.replyToId != null && !m.deleted)
          GestureDetector(
            onTap: () => widget.onJump(m.replyToId!),
            child: Container(
              margin: const EdgeInsets.only(bottom: 5),
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
              decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(8), border: Border(left: BorderSide(color: mine ? Colors.white : Lune.c300, width: 3))),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(m.replySenderId == widget.myId ? 'You' : widget.peerName, style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12.5, color: mine ? Colors.white : Lune.c300)),
                Text(m.replyPreview, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Colors.white70)),
              ]),
            ),
          ),
        content,
        const SizedBox(height: 2),
        Align(alignment: Alignment.bottomRight, widthFactor: 1, child: meta),
      ]),
    );

    return GestureDetector(
      onLongPress: widget.onLongPress,
      onHorizontalDragUpdate: widget.onSwipeReply == null ? null : (d) => setState(() => drag = (drag + d.delta.dx).clamp(0, 90)),
      onHorizontalDragEnd: widget.onSwipeReply == null ? null : (_) {
        if (drag > 55) { HapticFeedback.lightImpact(); widget.onSwipeReply!(); }
        setState(() => drag = 0);
      },
      child: Padding(
        padding: EdgeInsets.only(top: 3, bottom: counts.isEmpty ? 3 : 16),
        child: Stack(clipBehavior: Clip.none, children: [
          if (drag > 8) Positioned(left: 4, top: 0, bottom: 0, child: Icon(Icons.reply, color: drag > 55 ? Lune.c300 : Colors.white38)),
          Transform.translate(
            offset: Offset(drag, 0),
            child: Align(alignment: mine ? Alignment.centerRight : Alignment.centerLeft, child: Stack(clipBehavior: Clip.none, children: [
              bubble,
              if (counts.isNotEmpty)
                Positioned(
                  bottom: -14,
                  right: mine ? 8 : null,
                  left: mine ? null : 8,
                  child: Row(children: [
                    for (final e in counts.entries)
                      GestureDetector(
                        onTap: () => widget.onReact(e.key),
                        child: Container(
                          margin: const EdgeInsets.only(right: 3),
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(color: Lune.surfaceHigh, borderRadius: BorderRadius.circular(12), border: Border.all(color: m.reactions.any((r) => r['emoji'] == e.key && r['user_id'] == widget.myId) ? Lune.c300 : Colors.white24)),
                          child: Text(e.value > 1 ? '${e.key} ${e.value}' : e.key, style: const TextStyle(fontSize: 13)),
                        ),
                      ),
                  ]),
                ),
            ])),
          ),
        ]),
      ),
    );
  }
}
