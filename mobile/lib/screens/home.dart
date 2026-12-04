import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../core/session.dart';
import 'chats.dart';
import 'feed.dart';
import 'notifications.dart';
import 'profile.dart';
import 'search.dart';

/// The five tabs: Home, Search, Messages, Activity, Profile, with unread badges.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int tab = 0;
  int unreadMessages = 0;
  int unreadActivity = 0;
  Timer? timer;
  final notifications = GlobalKey<NotificationsScreenState>();

  @override
  void initState() {
    super.initState();
    counts();
    timer = Timer.periodic(const Duration(seconds: 30), (_) => counts());
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  Future<void> counts() async {
    try {
      final results = await Future.wait([api.get('/api/messages', query: {'count': '1'}), api.get('/api/notifications', query: {'limit': 1})]);
      if (!mounted) return;
      setState(() {
        unreadMessages = (asJson(results[0])['unread'] as num?)?.toInt() ?? 0;
        unreadActivity = (asJson(results[1])['unread'] as num?)?.toInt() ?? 0;
      });
    } catch (_) {}
  }

  Widget badge(Widget icon, int count) => count > 0 ? Badge(label: Text(count > 99 ? '99+' : '$count'), child: icon) : icon;

  @override
  Widget build(BuildContext context) {
    final me = context.watch<Session>().me!;
    return Scaffold(
      body: IndexedStack(index: tab, children: [
        const FeedScreen(),
        const SearchScreen(isTab: true),
        ChatsScreen(onChanged: counts),
        NotificationsScreen(key: notifications, onRead: counts),
        ProfileScreen(username: me.username, isTab: true),
      ]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        labelBehavior: NavigationDestinationLabelBehavior.onlyShowSelected,
        onDestinationSelected: (i) {
          if (i == 3 && tab != 3) notifications.currentState?.load();
          setState(() => tab = i);
        },
        destinations: [
          const NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
          const NavigationDestination(icon: Icon(Icons.search), label: 'Search'),
          NavigationDestination(icon: badge(const Icon(Icons.chat_bubble_outline), unreadMessages), selectedIcon: badge(const Icon(Icons.chat_bubble), unreadMessages), label: 'Messages'),
          NavigationDestination(icon: badge(const Icon(Icons.notifications_none), unreadActivity), selectedIcon: badge(const Icon(Icons.notifications), unreadActivity), label: 'Activity'),
          const NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
    );
  }
}
