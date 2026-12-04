import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../screens/call.dart';

/// One-to-one voice and video calls, speaking the same protocol as the website (so a phone can call a
/// browser): the server keeps the call record and passes offer / answer / ICE messages, which this polls
/// for — every few seconds while idle (to notice incoming calls), about once a second on a call. The
/// same poll tells the server you're online (about every 30 seconds while the app is open).
class CallService extends ChangeNotifier with WidgetsBindingObserver {
  CallService(this.navKey);
  final GlobalKey<NavigatorState> navKey;

  Json? call;
  bool joined = false;
  String connection = 'idle';
  bool muted = false;
  bool cameraOff = false;
  bool speaker = false;
  bool busy = false;
  final localRenderer = RTCVideoRenderer();
  final remoteRenderer = RTCVideoRenderer();
  bool _renderersReady = false;

  MediaStream? _local;
  RTCPeerConnection? _pc;
  int _after = 0;
  final _pending = <Map<String, dynamic>>[];
  Future<void> _queue = Future.value();
  Timer? _timer;
  bool _polling = false;
  int _failures = 0;
  DateTime _lastBeat = DateTime.fromMillisecondsSinceEpoch(0);
  bool _foreground = true;
  bool _screenOpen = false;
  String? _myId;
  List<Map<String, dynamic>> _ice = const [{'urls': ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']}];

  bool get ringing => call != null && !joined && call!['status'] == 'ringing' && call!['callee_id'] == _myId;
  Author get peer => Author(asJson(call?['peer']));
  bool get video => call?['kind'] == 'video';

  Future<void> startFor(String myId) async {
    if (_myId == myId) return;
    _myId = myId;
    if (!_renderersReady) {
      await localRenderer.initialize();
      await remoteRenderer.initialize();
      _renderersReady = true;
    }
    WidgetsBinding.instance.addObserver(this);
    _tick();
  }

  void stopAll() {
    _timer?.cancel();
    _myId = null;
    WidgetsBinding.instance.removeObserver(this);
    _teardown();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (_foreground) {
      _timer?.cancel();
      _tick();
    }
  }

  Future<void> _tick() async {
    if (_myId == null) return;
    await poll();
    if (_myId == null) return;
    final delay = joined ? 1000 : _failures >= 3 ? 30000 : _foreground ? 4000 : 15000;
    _timer?.cancel();
    _timer = Timer(Duration(milliseconds: delay), _tick);
  }

  Future<void> poll() async {
    if (_myId == null || _polling) return;
    _polling = true;
    try {
      final beat = _foreground && DateTime.now().difference(_lastBeat) > const Duration(seconds: 30);
      final data = asJson(await api.post('/api/calls/poll', {'callId': joined ? (call?['id']) : null, 'after': _after, if (beat) 'presence': true}));
      if (beat) _lastBeat = DateTime.now();
      _failures = 0;
      await _apply(data);
    } catch (_) {
      _failures++;
    } finally {
      _polling = false;
    }
  }

  Future<void> _apply(Json data) async {
    final next = data['call'] is Map ? asJson(data['call']) : null;
    final current = call;
    if (next == null) {
      if (current != null) _end(current['status'] == 'ringing' && !joined ? 'Missed call from ${peer.name}' : 'Call ended');
      return;
    }
    if (current == null) {
      if (next['status'] == 'ringing' && next['callee_id'] == _myId) {
        call = next;
        notifyListeners();
        _openScreen();
        HapticFeedback.heavyImpact();
      }
      return;
    }
    if (next['id'] != current['id']) {
      if (joined) {
        _end('Call ended');
      } else if (next['status'] == 'ringing' && next['callee_id'] == _myId) {
        call = next;
        notifyListeners();
      } else {
        _end(null);
      }
      return;
    }
    if (next['status'] == 'ended') return _end(_endNotice(next));
    if (next['status'] != current['status']) {
      call = next;
      notifyListeners();
    }
    if (!joined) return;
    if (next['status'] == 'active' && next['caller_id'] == _myId && _pc == null) unawaited(_beginNegotiation());
    for (final signal in asJsonList(data['signals'])) {
      _after = (signal['id'] as num).toInt() > _after ? (signal['id'] as num).toInt() : _after;
      await _handleSignal(signal);
    }
  }

  String _endNotice(Json c) {
    final iCalled = c['caller_id'] == _myId;
    return switch (c['end_reason']) {
      'declined' => iCalled ? '${peer.name} declined the call.' : 'Call declined.',
      'missed' => iCalled ? '${peer.name} didn’t answer.' : 'Missed call from ${peer.name}.',
      'cancelled' => 'Missed call from ${peer.name}.',
      'failed' || 'dropped' => 'The call was lost. Check your connection.',
      _ => 'Call ended.',
    };
  }

  void _openScreen() {
    if (_screenOpen) return;
    final nav = navKey.currentState;
    if (nav == null) return;
    _screenOpen = true;
    nav.push(MaterialPageRoute(builder: (_) => const CallScreen(), fullscreenDialog: true)).whenComplete(() => _screenOpen = false);
  }

  Future<void> _loadIce() async {
    try {
      final data = asJson(await api.get('/api/calls/ice'));
      final servers = asJsonList(data['iceServers']);
      if (servers.isNotEmpty) _ice = servers;
    } catch (_) {}
  }

  Future<MediaStream> _media(bool withVideo) => navigator.mediaDevices.getUserMedia({
        'audio': {'echoCancellation': true, 'noiseSuppression': true, 'autoGainControl': true},
        'video': withVideo ? {'facingMode': 'user', 'width': 1280, 'height': 720} : false,
      });

  Future<void> start(BuildContext context, Author person, String kind) async {
    if (call != null || busy) {
      _say('You’re already on a call.');
      return;
    }
    busy = true;
    notifyListeners();
    try {
      final ice = _loadIce();
      _local = await _media(kind == 'video');
      localRenderer.srcObject = _local;
      await ice;
      try {
        call = asJson(await api.post('/api/calls', {'to': person.id, 'kind': kind}));
      } catch (e) {
        await _stopLocal();
        rethrow;
      }
      _after = 0;
      joined = true;
      connection = 'connecting';
      speaker = kind == 'video';
      await Helper.setSpeakerphoneOn(speaker);
      notifyListeners();
      _openScreen();
      unawaited(poll());
    } catch (e) {
      _say(e is ApiError ? e.message : 'Allow the microphone${kind == 'video' ? ' and camera' : ''} to make calls.');
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> accept() async {
    final current = call;
    if (current == null || joined || busy) return;
    busy = true;
    notifyListeners();
    try {
      final ice = _loadIce();
      try {
        _local = await _media(current['kind'] == 'video');
      } catch (_) {
        await api.post('/api/calls/${current['id']}/answer', {'accept': false}).catchError((_) => null);
        _end('Allow the microphone to answer calls.');
        return;
      }
      localRenderer.srcObject = _local;
      await ice;
      final updated = asJson(await api.post('/api/calls/${current['id']}/answer', {'accept': true}));
      if (updated['status'] != 'active') return _end(updated['status'] == 'ended' ? _endNotice(updated) : null);
      call = updated;
      _after = 0;
      joined = true;
      connection = 'connecting';
      speaker = current['kind'] == 'video';
      await Helper.setSpeakerphoneOn(speaker);
      notifyListeners();
      unawaited(poll());
    } catch (e) {
      _say(e is ApiError ? e.message : 'The call couldn’t be answered.');
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> decline() async {
    final current = call;
    if (current == null) return;
    _end(null);
    await api.post('/api/calls/${current['id']}/answer', {'accept': false}).catchError((_) => null);
  }

  Future<void> hangup() async {
    final current = call;
    if (current == null) return;
    _end(null);
    await api.post('/api/calls/${current['id']}/end').catchError((_) => null);
  }

  void toggleMute() {
    muted = !muted;
    for (final t in _local?.getAudioTracks() ?? <MediaStreamTrack>[]) {
      t.enabled = !muted;
    }
    notifyListeners();
  }

  void toggleCamera() {
    cameraOff = !cameraOff;
    for (final t in _local?.getVideoTracks() ?? <MediaStreamTrack>[]) {
      t.enabled = !cameraOff;
    }
    notifyListeners();
  }

  Future<void> flipCamera() async {
    final track = _local?.getVideoTracks().firstOrNull;
    if (track != null) await Helper.switchCamera(track);
  }

  Future<void> toggleSpeaker() async {
    speaker = !speaker;
    await Helper.setSpeakerphoneOn(speaker);
    notifyListeners();
  }

  Future<void> _send(String kind, Object payload) {
    final id = call?['id'];
    if (id == null) return Future.value();
    // One at a time, in order, so an offer always arrives before the candidates that follow it.
    _queue = _queue.then((_) => api.post('/api/calls/$id/signal', {'kind': kind, 'payload': payload}).then((_) {}).catchError((_) {}));
    return _queue;
  }

  Future<RTCPeerConnection> _createPeer() async {
    final pc = await createPeerConnection({'iceServers': _ice, 'sdpSemantics': 'unified-plan'});
    for (final track in _local?.getTracks() ?? <MediaStreamTrack>[]) {
      await pc.addTrack(track, _local!);
    }
    pc.onTrack = (event) {
      if (event.streams.isNotEmpty) {
        remoteRenderer.srcObject = event.streams.first;
        notifyListeners();
      }
    };
    pc.onIceCandidate = (candidate) {
      if (candidate.candidate != null) _send('candidate', candidate.toMap());
    };
    pc.onConnectionState = (state) {
      if (_pc != pc) return;
      switch (state) {
        case RTCPeerConnectionState.RTCPeerConnectionStateConnected:
          connection = 'connected';
        case RTCPeerConnectionState.RTCPeerConnectionStateDisconnected:
          connection = 'reconnecting';
        case RTCPeerConnectionState.RTCPeerConnectionStateFailed:
          final id = call?['id'];
          _end('The call couldn’t connect. Check your connection and try again.');
          if (id != null) api.post('/api/calls/$id/end', {'reason': 'failed'}).catchError((_) => null);
          return;
        default:
          connection = 'connecting';
      }
      notifyListeners();
    };
    return pc;
  }

  Future<void> _flush(RTCPeerConnection pc) async {
    final queued = List.of(_pending);
    _pending.clear();
    for (final c in queued) {
      try {
        await pc.addCandidate(RTCIceCandidate(c['candidate'] as String?, c['sdpMid'] as String?, (c['sdpMLineIndex'] as num?)?.toInt()));
      } catch (_) {}
    }
  }

  Future<void> _beginNegotiation() async {
    if (_pc != null) return;
    final pc = await _createPeer();
    _pc = pc;
    final offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await _send('offer', offer.toMap());
  }

  Future<void> _handleSignal(Json signal) async {
    final current = call;
    if (current == null) return;
    final payload = asJson(signal['payload']);
    try {
      switch (signal['kind']) {
        case 'offer':
          if (current['caller_id'] == _myId) return;
          final pc = _pc ?? await _createPeer();
          _pc = pc;
          await pc.setRemoteDescription(RTCSessionDescription(payload['sdp'] as String?, payload['type'] as String?));
          await _flush(pc);
          final answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await _send('answer', answer.toMap());
        case 'answer':
          final pc = _pc;
          if (pc != null && pc.signalingState == RTCSignalingState.RTCSignalingStateHaveLocalOffer) {
            await pc.setRemoteDescription(RTCSessionDescription(payload['sdp'] as String?, payload['type'] as String?));
            await _flush(pc);
          }
        default:
          final pc = _pc;
          if (pc != null && await pc.getRemoteDescription() != null) {
            await pc.addCandidate(RTCIceCandidate(payload['candidate'] as String?, payload['sdpMid'] as String?, (payload['sdpMLineIndex'] as num?)?.toInt()));
          } else {
            _pending.add(payload);
          }
      }
    } catch (_) {
      // A bad message from the other side must not break the call.
    }
  }

  Future<void> _stopLocal() async {
    for (final t in _local?.getTracks() ?? <MediaStreamTrack>[]) {
      await t.stop();
    }
    await _local?.dispose();
    _local = null;
  }

  void _end(String? message) {
    _teardown();
    if (message != null) _say(message);
  }

  void _teardown() {
    _pc?.close();
    _pc = null;
    unawaited(_stopLocal());
    if (_renderersReady) {
      localRenderer.srcObject = null;
      remoteRenderer.srcObject = null;
    }
    _pending.clear();
    _after = 0;
    joined = false;
    call = null;
    connection = 'idle';
    muted = false;
    cameraOff = false;
    notifyListeners();
  }

  void _say(String message) {
    final context = navKey.currentContext;
    if (context == null) return;
    ScaffoldMessenger.maybeOf(context)?.showSnackBar(SnackBar(content: Text(message)));
  }
}
