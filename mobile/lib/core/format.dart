import 'package:intl/intl.dart';

/// "now", "5m", "3h", "2d", then "12 Nov" — like X.
String ago(DateTime time) {
  final diff = DateTime.now().difference(time);
  if (diff.inSeconds < 45) return 'now';
  if (diff.inMinutes < 60) return '${diff.inMinutes}m';
  if (diff.inHours < 24) return '${diff.inHours}h';
  if (diff.inDays < 7) return '${diff.inDays}d';
  return DateFormat(time.year == DateTime.now().year ? 'd MMM' : 'd MMM yyyy').format(time);
}

String clock(DateTime time) => DateFormat.jm().format(time);

/// Chat list times: the time today, "Yesterday", the weekday this week, else the date.
String listTime(DateTime time) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(time.year, time.month, time.day);
  final days = today.difference(day).inDays;
  if (days == 0) return clock(time);
  if (days == 1) return 'Yesterday';
  if (days < 7) return DateFormat.E().format(time);
  return DateFormat('d/M/yy').format(time);
}

String dayLabel(DateTime time) {
  final now = DateTime.now();
  final days = DateTime(now.year, now.month, now.day).difference(DateTime(time.year, time.month, time.day)).inDays;
  if (days == 0) return 'Today';
  if (days == 1) return 'Yesterday';
  return DateFormat(time.year == now.year ? 'EEEE, d MMMM' : 'd MMMM yyyy').format(time);
}

/// "last seen 14:03" (today) / "last seen yesterday 14:03" / "last seen 12 Nov".
String lastSeen(DateTime time) {
  final label = dayLabel(time);
  if (label == 'Today') return 'last seen ${clock(time)}';
  if (label == 'Yesterday') return 'last seen yesterday ${clock(time)}';
  return 'last seen ${DateFormat('d MMM').format(time)}';
}

/// 1234 → "1.2K".
String compact(int value) => NumberFormat.compact().format(value);

String duration(int ms) {
  final seconds = (ms / 1000).round();
  return '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
}
