import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

/// A new post: text, up to 10 pictures, an optional poll, and an optional time to publish it.
class ComposeScreen extends StatefulWidget {
  const ComposeScreen({super.key, this.quoteOf});
  final String? quoteOf;
  @override
  State<ComposeScreen> createState() => _ComposeScreenState();
}

class _ComposeScreenState extends State<ComposeScreen> {
  final text = TextEditingController();
  final pictures = <({Uint8List bytes, String type})>[];
  List<TextEditingController>? poll;
  int pollHours = 24;
  DateTime? publishAt;
  bool posting = false;
  String progress = '';

  @override
  void initState() {
    super.initState();
    text.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    text.dispose();
    for (final c in poll ?? <TextEditingController>[]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> addPictures() async {
    final files = await ImagePicker().pickMultiImage(maxWidth: 2048, maxHeight: 2048, imageQuality: 85, limit: 10 - pictures.length);
    for (final file in files.take(10 - pictures.length)) {
      final bytes = await file.readAsBytes();
      if (bytes.length > 4 * 1024 * 1024) {
        if (mounted) toast(context, 'A picture was over 4 MB and was skipped.', error: true);
        continue;
      }
      pictures.add((bytes: bytes, type: file.mimeType ?? (file.path.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg')));
    }
    if (mounted) setState(() {});
  }

  Future<void> schedule() async {
    final now = DateTime.now();
    final day = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 30)), initialDate: now);
    if (day == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(now.add(const Duration(hours: 1))));
    if (time == null) return;
    final at = DateTime(day.year, day.month, day.day, time.hour, time.minute);
    if (at.isBefore(now.add(const Duration(minutes: 3)))) {
      if (mounted) toast(context, 'Pick a time at least a few minutes from now.', error: true);
      return;
    }
    setState(() => publishAt = at);
  }

  bool get ready {
    final options = poll?.where((c) => c.text.trim().isNotEmpty).length ?? 0;
    if (poll != null && (options < 2 || text.text.trim().isEmpty)) return false;
    return text.text.trim().isNotEmpty || pictures.isNotEmpty;
  }

  Future<void> post() async {
    if (!ready || posting) return;
    setState(() => posting = true);
    final ok = await attempt(context, () async {
      final urls = <String>[];
      for (var i = 0; i < pictures.length; i++) {
        setState(() => progress = 'Uploading ${i + 1}/${pictures.length}…');
        urls.add(await api.uploadMedia(pictures[i].bytes, pictures[i].type));
      }
      setState(() => progress = publishAt != null ? 'Scheduling…' : 'Posting…');
      await api.post('/api/posts', {
        'parts': [{'content': text.text.trim(), 'images': urls}],
        if (widget.quoteOf != null) 'quote_of': widget.quoteOf,
        if (poll != null) 'poll': {'options': poll!.map((c) => c.text.trim()).where((t) => t.isNotEmpty).toList(), 'hours': pollHours},
        if (publishAt != null) 'publish_at': publishAt!.toUtc().toIso8601String(),
      });
    }, success: publishAt != null ? 'Scheduled for ${DateFormat('d MMM, HH:mm').format(publishAt!)}' : 'Posted');
    if (!mounted) return;
    setState(() { posting = false; progress = ''; });
    if (ok) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final me = context.watch<Session>().me;
    return Scaffold(
      appBar: AppBar(
        leading: IconButton(tooltip: 'Close', icon: const Icon(Icons.close), onPressed: () => Navigator.pop(context)),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: FilledButton(
              onPressed: ready && !posting ? post : null,
              child: posting ? Text(progress) : Text(publishAt != null ? 'Schedule' : 'Post'),
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(children: [
          Expanded(
            child: ListView(padding: const EdgeInsets.all(14), children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (me != null) Avatar(me, size: 42),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: text,
                    autofocus: true,
                    maxLines: null,
                    maxLength: 2000,
                    style: const TextStyle(fontSize: 18),
                    decoration: InputDecoration(filled: false, border: InputBorder.none, hintText: poll != null ? 'Ask a question…' : 'What’s happening?'),
                  ),
                ),
              ]),
              if (pictures.isNotEmpty)
                SizedBox(
                  height: 110,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: pictures.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (_, i) => Stack(children: [
                      ClipRRect(borderRadius: BorderRadius.circular(12), child: Image.memory(pictures[i].bytes, width: 110, height: 110, fit: BoxFit.cover)),
                      Positioned(right: 2, top: 2, child: IconButton.filledTonal(iconSize: 16, tooltip: 'Remove picture', onPressed: () => setState(() => pictures.removeAt(i)), icon: const Icon(Icons.close))),
                    ]),
                  ),
                ),
              if (poll != null) ...[
                const SizedBox(height: 12),
                for (var i = 0; i < poll!.length; i++)
                  Padding(padding: const EdgeInsets.only(bottom: 8), child: TextField(controller: poll![i], maxLength: 80, onChanged: (_) => setState(() {}), decoration: InputDecoration(hintText: 'Option ${i + 1}', counterText: ''))),
                Row(children: [
                  if (poll!.length < 4) TextButton.icon(onPressed: () => setState(() => poll!.add(TextEditingController())), icon: const Icon(Icons.add), label: const Text('Add option')),
                  const Spacer(),
                  DropdownButton<int>(
                    value: pollHours,
                    items: const [DropdownMenuItem(value: 1, child: Text('1 hour')), DropdownMenuItem(value: 6, child: Text('6 hours')), DropdownMenuItem(value: 24, child: Text('1 day')), DropdownMenuItem(value: 72, child: Text('3 days')), DropdownMenuItem(value: 168, child: Text('1 week'))],
                    onChanged: (v) => setState(() => pollHours = v ?? 24),
                  ),
                  TextButton(onPressed: () => setState(() => poll = null), child: const Text('Remove poll', style: TextStyle(color: Colors.redAccent))),
                ]),
              ],
              if (publishAt != null)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Chip(
                    avatar: const Icon(Icons.schedule, size: 18, color: Lune.c300),
                    label: Text('Publishes ${DateFormat('EEE d MMM, HH:mm').format(publishAt!)}'),
                    onDeleted: () => setState(() => publishAt = null),
                  ),
                ),
            ]),
          ),
          const Divider(),
          Row(children: [
            IconButton(tooltip: 'Add pictures', icon: const Icon(Icons.image_outlined, color: Lune.c300), onPressed: pictures.length >= 10 || posting ? null : addPictures),
            IconButton(tooltip: 'Add a poll', icon: const Icon(Icons.poll_outlined, color: Lune.c300), onPressed: poll != null || posting ? null : () => setState(() => poll = [TextEditingController(), TextEditingController()])),
            IconButton(tooltip: 'Schedule for later', icon: Icon(Icons.schedule, color: publishAt != null ? Lune.c200 : Lune.c300), onPressed: posting ? null : schedule),
            const Spacer(),
            if (pictures.isNotEmpty) Text('${pictures.length}/10', style: const TextStyle(color: Lune.faint)),
            const SizedBox(width: 14),
          ]),
        ]),
      ),
    );
  }
}
