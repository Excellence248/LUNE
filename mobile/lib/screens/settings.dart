import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  bool? hideLastSeen;
  bool available = true;

  @override
  void initState() {
    super.initState();
    api.get('/api/me/privacy').then((data) {
      final j = asJson(data);
      if (mounted) setState(() { available = j['available'] == true; hideLastSeen = j['hide_last_seen'] == true; });
    }).catchError((_) {});
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(children: [
        if (session.me != null) ListTile(leading: Avatar(session.me!, size: 44), title: Text(session.me!.name), subtitle: Text('@${session.me!.username}', style: const TextStyle(color: Lune.faint))),
        const Divider(),
        const _Header('Privacy'),
        SwitchListTile(
          title: const Text('Show online and last seen'),
          subtitle: Text(available ? 'Off: people won’t see when you’re online, and you won’t see theirs.' : 'Not available yet.', style: const TextStyle(color: Lune.muted)),
          value: hideLastSeen == null ? true : !hideLastSeen!,
          onChanged: !available || hideLastSeen == null
              ? null
              : (show) => attempt(context, () async {
                    final res = asJson(await api.post('/api/me/privacy', {'hide_last_seen': !show}));
                    if (mounted) setState(() => hideLastSeen = res['hide_last_seen'] == true);
                  }),
        ),
        const _Header('More'),
        ListTile(
          leading: const Icon(Icons.public),
          title: const Text('Open Lune on the web'),
          subtitle: const Text('Wallet, trading, communities and the rest', style: TextStyle(color: Lune.muted)),
          onTap: () => launchUrl(Uri.parse(kBaseUrl), mode: LaunchMode.externalApplication),
        ),
        ListTile(
          leading: const Icon(Icons.logout, color: Colors.redAccent),
          title: const Text('Sign out', style: TextStyle(color: Colors.redAccent)),
          onTap: () async {
            await session.signOut();
            if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
          },
        ),
        const Padding(padding: EdgeInsets.all(20), child: Text('Lune for Android · Flutter edition', style: TextStyle(color: Lune.faint), textAlign: TextAlign.center)),
      ]),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 18, 16, 6), child: Text(text, style: const TextStyle(color: Lune.c300, fontWeight: FontWeight.w700)));
}
