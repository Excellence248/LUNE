import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/gestures.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/models.dart';
import '../core/theme.dart';

void toast(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Row(children: [
        Icon(error ? Icons.error_outline : Icons.check_circle_outline, color: error ? Colors.redAccent : Lune.green, size: 18),
        const SizedBox(width: 10),
        Expanded(child: Text(message)),
      ]),
    ));
}

/// Runs an action and shows its error (if any) as a toast. Returns whether it worked.
Future<bool> attempt(BuildContext context, Future<void> Function() action, {String? success}) async {
  try {
    await action();
    if (success != null && context.mounted) toast(context, success);
    return true;
  } catch (e) {
    if (context.mounted) toast(context, e is ApiError ? e.message : 'That didn’t work. Please try again.', error: true);
    return false;
  }
}

/// A picture from the server. Members-only pictures need the sign-in cookie, so it is always sent.
class NetImage extends StatelessWidget {
  const NetImage(this.url, {super.key, this.fit = BoxFit.cover, this.width, this.height});
  final String url;
  final BoxFit fit;
  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    final src = Api.abs(url);
    if (src.isEmpty) return Container(width: width, height: height, color: Lune.surfaceHigh);
    return CachedNetworkImage(
      imageUrl: src,
      httpHeaders: api.imageHeaders,
      fit: fit,
      width: width,
      height: height,
      fadeInDuration: const Duration(milliseconds: 120),
      placeholder: (_, __) => Container(width: width, height: height, color: Lune.surfaceHigh),
      errorWidget: (_, __, ___) => Container(width: width, height: height, color: Lune.surfaceHigh, child: const Icon(Icons.broken_image_outlined, color: Lune.faint)),
    );
  }
}

class Avatar extends StatelessWidget {
  const Avatar(this.author, {super.key, this.size = 44, this.ring});
  final Author author;
  final double size;
  final Color? ring;

  @override
  Widget build(BuildContext context) {
    final url = author.avatarUrl;
    final circle = ClipOval(
      child: SizedBox(
        width: size,
        height: size,
        child: url.isEmpty
            ? Container(
                color: Lune.c900,
                alignment: Alignment.center,
                child: Text(author.initial, style: TextStyle(fontSize: size * 0.4, fontWeight: FontWeight.w600, color: Lune.c200)),
              )
            : NetImage(url, width: size, height: size),
      ),
    );
    if (ring == null) return circle;
    return Container(padding: const EdgeInsets.all(2.5), decoration: BoxDecoration(shape: BoxShape.circle, color: ring), child: Container(
      padding: const EdgeInsets.all(2), decoration: const BoxDecoration(shape: BoxShape.circle, color: Lune.background), child: circle));
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.action});
  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 44, color: Lune.c300),
            const SizedBox(height: 14),
            Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
            if (message != null) ...[const SizedBox(height: 6), Text(message!, textAlign: TextAlign.center, style: const TextStyle(color: Lune.muted, height: 1.4))],
            if (action != null) ...[const SizedBox(height: 16), action!],
          ]),
        ),
      );
}

final _linkPattern = RegExp(r'(https?://[^\s<>"]+)|(@[A-Za-z0-9_]{3,64})|(#[A-Za-z0-9_]{2,50})');

/// Post and message text with tappable links, @mentions and #hashtags.
class RichBody extends StatelessWidget {
  const RichBody(this.text, {super.key, this.style, this.onMention, this.onHashtag, this.maxLines});
  final String text;
  final TextStyle? style;
  final void Function(String username)? onMention;
  final void Function(String tag)? onHashtag;
  final int? maxLines;

  @override
  Widget build(BuildContext context) {
    final base = style ?? const TextStyle(fontSize: 15.5, height: 1.4, color: Colors.white);
    final spans = <InlineSpan>[];
    var at = 0;
    for (final match in _linkPattern.allMatches(text)) {
      if (match.start > at) spans.add(TextSpan(text: text.substring(at, match.start)));
      final value = match.group(0)!;
      final recognizer = TapGestureRecognizer()
        ..onTap = () {
          if (value.startsWith('@')) {
            onMention?.call(value.substring(1));
          } else if (value.startsWith('#')) {
            onHashtag?.call(value.substring(1));
          } else {
            launchUrl(Uri.parse(value), mode: LaunchMode.externalApplication);
          }
        };
      spans.add(TextSpan(text: value, style: const TextStyle(color: Lune.c300), recognizer: recognizer));
      at = match.end;
    }
    if (at < text.length) spans.add(TextSpan(text: text.substring(at)));
    return Text.rich(TextSpan(style: base, children: spans), maxLines: maxLines, overflow: maxLines == null ? null : TextOverflow.ellipsis);
  }
}

/// Full-screen pictures with swipe between them and pinch to zoom.
class PhotoViewer extends StatelessWidget {
  const PhotoViewer({super.key, required this.urls, this.start = 0});
  final List<String> urls;
  final int start;

  static void open(BuildContext context, List<String> urls, [int start = 0]) =>
      Navigator.of(context).push(PageRouteBuilder(opaque: false, pageBuilder: (_, __, ___) => PhotoViewer(urls: urls, start: start)));

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black.withValues(alpha: 0.95),
        body: Stack(children: [
          PageView.builder(
            controller: PageController(initialPage: start),
            itemCount: urls.length,
            itemBuilder: (_, i) => InteractiveViewer(child: Center(child: NetImage(urls[i], fit: BoxFit.contain))),
          ),
          SafeArea(child: Align(alignment: Alignment.topRight, child: IconButton(icon: const Icon(Icons.close, color: Colors.white), onPressed: () => Navigator.pop(context)))),
        ]),
      );
}
