import 'dart:async';

import 'package:just_audio/just_audio.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/theme.dart';

/// A voice message: play/pause, its waveform filling as it plays, and the time.
class VoiceBubble extends StatefulWidget {
  const VoiceBubble({super.key, required this.voiceId, required this.durationMs, required this.peaks, required this.mine});
  final String voiceId;
  final int durationMs;
  final List<int> peaks;
  final bool mine;
  @override
  State<VoiceBubble> createState() => _VoiceBubbleState();
}

class _VoiceBubbleState extends State<VoiceBubble> {
  AudioPlayer? player;
  Duration position = Duration.zero;
  bool playing = false;
  bool loading = false;
  final subs = <StreamSubscription<dynamic>>[];

  @override
  void dispose() {
    for (final s in subs) {
      s.cancel();
    }
    player?.dispose();
    super.dispose();
  }

  Future<void> toggle() async {
    var p = player;
    if (p == null) {
      setState(() => loading = true);
      p = AudioPlayer();
      try {
        await p.setAudioSource(AudioSource.uri(Uri.parse(Api.abs('/api/voice/${widget.voiceId}')), headers: api.imageHeaders));
      } catch (_) {
        await p.dispose();
        if (mounted) setState(() => loading = false);
        return;
      }
      subs.add(p.positionStream.listen((d) { if (mounted) setState(() => position = d); }));
      subs.add(p.playerStateStream.listen((s) {
        if (!mounted) return;
        if (s.processingState == ProcessingState.completed) {
          p!.pause();
          p.seek(Duration.zero);
        }
        setState(() => playing = s.playing && s.processingState != ProcessingState.completed);
      }));
      player = p;
      if (mounted) setState(() => loading = false);
    }
    playing ? await p.pause() : await p.play();
  }

  @override
  Widget build(BuildContext context) {
    final total = widget.durationMs <= 0 ? 1 : widget.durationMs;
    final share = (position.inMilliseconds / total).clamp(0.0, 1.0);
    final bars = widget.peaks.isEmpty ? List.filled(32, 30) : widget.peaks;
    final played = widget.mine ? Colors.white : Lune.c300;
    final rest = widget.mine ? Colors.white38 : Colors.white24;
    return SizedBox(
      width: 220,
      child: Row(children: [
        IconButton(
          tooltip: playing ? 'Pause' : 'Play voice message',
          onPressed: loading ? null : toggle,
          icon: loading ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(playing ? Icons.pause_circle_filled : Icons.play_circle_fill, size: 36, color: played),
        ),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            SizedBox(
              height: 26,
              child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
                for (var i = 0; i < bars.length; i++)
                  Expanded(child: Container(
                    margin: const EdgeInsets.symmetric(horizontal: 0.6),
                    height: 4 + 22 * (bars[i].clamp(0, 100) / 100),
                    decoration: BoxDecoration(color: i / bars.length <= share ? played : rest, borderRadius: BorderRadius.circular(2)),
                  )),
              ]),
            ),
            Text(duration(playing || position > Duration.zero ? position.inMilliseconds : widget.durationMs), style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
          ]),
        ),
      ]),
    );
  }
}
