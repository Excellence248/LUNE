import 'dart:async';

import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/format.dart';
import '../core/theme.dart';
import '../services/calls.dart';
import '../widgets/common.dart';

/// Full-screen call: ringing (accept / decline), calling, and in-call controls with video.
class CallScreen extends StatefulWidget {
  const CallScreen({super.key});
  @override
  State<CallScreen> createState() => _CallScreenState();
}

class _CallScreenState extends State<CallScreen> {
  Timer? clockTimer;
  DateTime? connectedAt;

  @override
  void initState() {
    super.initState();
    clockTimer = Timer.periodic(const Duration(seconds: 1), (_) { if (mounted) setState(() {}); });
  }

  @override
  void dispose() {
    clockTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final calls = context.watch<CallService>();
    if (calls.call == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted && Navigator.canPop(context)) Navigator.pop(context); });
      return const Scaffold(backgroundColor: Colors.black);
    }
    if (calls.connection == 'connected') connectedAt ??= DateTime.now();
    final peer = calls.peer;
    final status = calls.ringing
        ? (calls.video ? 'Incoming video call' : 'Incoming voice call')
        : calls.call!['status'] == 'ringing'
            ? 'Ringing…'
            : switch (calls.connection) {
                'connected' => duration(DateTime.now().difference(connectedAt!).inMilliseconds),
                'reconnecting' => 'Reconnecting…',
                _ => 'Connecting…',
              };
    final showVideo = calls.video && calls.joined;
    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: Colors.black,
        body: Stack(fit: StackFit.expand, children: [
          if (showVideo)
            RTCVideoView(calls.remoteRenderer, objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover)
          else
            Container(decoration: const BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Lune.c900, Colors.black]))),
          if (showVideo && !calls.cameraOff)
            Positioned(
              right: 16,
              top: 60,
              width: 110,
              height: 160,
              child: ClipRRect(borderRadius: BorderRadius.circular(14), child: RTCVideoView(calls.localRenderer, mirror: true, objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover)),
            ),
          SafeArea(
            child: Column(children: [
              const SizedBox(height: 40),
              if (!showVideo || calls.connection != 'connected') ...[
                Avatar(peer, size: 110),
                const SizedBox(height: 18),
              ],
              Text(peer.name, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700)),
              const SizedBox(height: 6),
              Text(status, style: const TextStyle(color: Colors.white70, fontSize: 16)),
              const Spacer(),
              if (calls.ringing)
                Padding(
                  padding: const EdgeInsets.only(bottom: 48),
                  child: Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                    _RoundButton(icon: Icons.call_end, color: Colors.red, label: 'Decline', onTap: calls.decline),
                    _RoundButton(icon: calls.video ? Icons.videocam : Icons.call, color: Lune.green, label: 'Accept', onTap: calls.busy ? null : calls.accept),
                  ]),
                )
              else
                Padding(
                  padding: const EdgeInsets.only(bottom: 40),
                  child: Wrap(alignment: WrapAlignment.center, spacing: 18, runSpacing: 18, children: [
                    _RoundButton(icon: calls.muted ? Icons.mic_off : Icons.mic, color: calls.muted ? Colors.white : Colors.white24, iconColor: calls.muted ? Colors.black : Colors.white, label: calls.muted ? 'Unmute' : 'Mute', onTap: calls.toggleMute),
                    _RoundButton(icon: calls.speaker ? Icons.volume_up : Icons.volume_down, color: calls.speaker ? Colors.white : Colors.white24, iconColor: calls.speaker ? Colors.black : Colors.white, label: 'Speaker', onTap: calls.toggleSpeaker),
                    if (calls.video) _RoundButton(icon: calls.cameraOff ? Icons.videocam_off : Icons.videocam, color: Colors.white24, label: calls.cameraOff ? 'Camera on' : 'Camera off', onTap: calls.toggleCamera),
                    if (calls.video) _RoundButton(icon: Icons.cameraswitch, color: Colors.white24, label: 'Flip', onTap: calls.flipCamera),
                    _RoundButton(icon: Icons.call_end, color: Colors.red, label: 'End', onTap: calls.hangup),
                  ]),
                ),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({required this.icon, required this.color, required this.label, required this.onTap, this.iconColor = Colors.white});
  final IconData icon;
  final Color color;
  final Color iconColor;
  final String label;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Column(mainAxisSize: MainAxisSize.min, children: [
        Semantics(
          button: true,
          label: label,
          child: Material(color: color, shape: const CircleBorder(), child: InkWell(customBorder: const CircleBorder(), onTap: onTap, child: Padding(padding: const EdgeInsets.all(18), child: Icon(icon, color: iconColor, size: 28)))),
        ),
        const SizedBox(height: 6),
        Text(label, style: const TextStyle(fontSize: 12, color: Colors.white70)),
      ]);
}
