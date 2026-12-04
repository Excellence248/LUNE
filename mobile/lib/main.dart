import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import 'core/api.dart';
import 'core/models.dart';
import 'core/session.dart';
import 'core/theme.dart';
import 'screens/auth.dart';
import 'screens/chat.dart';
import 'screens/home.dart';
import 'screens/post_detail.dart';
import 'screens/profile.dart';
import 'services/calls.dart';
import 'services/push.dart';

final navKey = GlobalKey<NavigatorState>();

/// Opens what a notification is about: `/messages/{username}`, `/post/{id}`, `/profile/{username}`.
Future<void> openUrl(String url) async {
  final nav = navKey.currentState;
  if (nav == null) return;
  final parts = Uri.parse(url).pathSegments;
  if (parts.length < 2) return;
  final value = Uri.decodeComponent(parts[1]);
  switch (parts[0]) {
    case 'post':
      nav.push(MaterialPageRoute(builder: (_) => PostDetailScreen(postId: value)));
    case 'profile':
      nav.push(MaterialPageRoute(builder: (_) => ProfileScreen(username: value)));
    case 'messages':
      try {
        final peer = Author(asJson(await api.get('/api/profiles/${Uri.encodeComponent(value)}')));
        nav.push(MaterialPageRoute(builder: (_) => ChatScreen(peer: peer)));
      } catch (_) {}
  }
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await api.init();
  final session = Session();
  final calls = CallService(navKey);
  final push = PushService(openUrl);
  session.beforeSignOut = () async {
    await push.unregister();
    calls.stopAll();
  };
  runApp(MultiProvider(
    providers: [ChangeNotifierProvider.value(value: session), ChangeNotifierProvider.value(value: calls)],
    child: LuneApp(push: push),
  ));
  await push.init();
  await session.refresh();
}

class LuneApp extends StatelessWidget {
  const LuneApp({super.key, required this.push});
  final PushService push;

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Lune',
        debugShowCheckedModeBanner: false,
        navigatorKey: navKey,
        theme: luneTheme(),
        home: _Gate(push: push),
      );
}

/// Loading → sign in → age check → the app. Once signed in: calls and phone notifications start.
class _Gate extends StatefulWidget {
  const _Gate({required this.push});
  final PushService push;
  @override
  State<_Gate> createState() => _GateState();
}

class _GateState extends State<_Gate> {
  String? started;

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    if (session.loading) {
      return Scaffold(body: Center(child: ClipRRect(borderRadius: BorderRadius.circular(24), child: Image.asset('assets/icon.png', width: 96, height: 96))));
    }
    final me = session.me;
    if (me == null) {
      started = null;
      return const AuthScreen();
    }
    if (session.ageStatus != 'ok') return const AgeScreen();
    if (started != me.id) {
      started = me.id;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        context.read<CallService>().startFor(me.id);
        widget.push.register();
      });
    }
    return const HomeShell();
  }
}
