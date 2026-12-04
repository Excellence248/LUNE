import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

/// Sign in or create an account with email, the same accounts as the website.
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool creating = false;
  bool busy = false;
  bool hide = true;
  String? error;
  String? notice;
  final email = TextEditingController();
  final password = TextEditingController();

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    final session = context.read<Session>();
    if (!email.text.contains('@')) return setState(() => error = 'Enter your email address.');
    if (password.text.length < 8) return setState(() => error = 'Passwords have at least 8 characters.');
    setState(() { busy = true; error = null; notice = null; });
    try {
      if (creating) {
        final ready = await session.signUp(email.text, password.text);
        if (!ready && mounted) setState(() { creating = false; notice = 'Check your inbox and confirm your email, then sign in here.'; });
      } else {
        await session.signIn(email.text, password.text);
      }
    } catch (e) {
      setState(() => error = e is ApiError ? e.message : 'That didn’t work. Please try again.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Container(
          decoration: const BoxDecoration(gradient: RadialGradient(center: Alignment(0, -0.8), radius: 1.2, colors: [Lune.c900, Lune.background])),
          child: SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: AutofillGroup(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      ClipRRect(borderRadius: BorderRadius.circular(24), child: Image.asset('assets/icon.png', width: 84, height: 84)),
                      const SizedBox(height: 18),
                      Text(creating ? 'Join Lune' : 'Welcome back', textAlign: TextAlign.center, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 6),
                      Text(creating ? 'Create your account with email. No wallet needed.' : 'Sign in with the email you use on Lune.', textAlign: TextAlign.center, style: const TextStyle(color: Lune.muted)),
                      const SizedBox(height: 28),
                      TextField(controller: email, keyboardType: TextInputType.emailAddress, autofillHints: const [AutofillHints.email], textInputAction: TextInputAction.next,
                          decoration: const InputDecoration(hintText: 'Email', prefixIcon: Icon(Icons.mail_outline))),
                      const SizedBox(height: 12),
                      TextField(
                        controller: password,
                        obscureText: hide,
                        autofillHints: [creating ? AutofillHints.newPassword : AutofillHints.password],
                        onSubmitted: (_) => submit(),
                        decoration: InputDecoration(
                          hintText: 'Password',
                          prefixIcon: const Icon(Icons.lock_outline),
                          suffixIcon: IconButton(tooltip: hide ? 'Show password' : 'Hide password', icon: Icon(hide ? Icons.visibility_outlined : Icons.visibility_off_outlined), onPressed: () => setState(() => hide = !hide)),
                        ),
                      ),
                      if (error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error!, style: const TextStyle(color: Colors.redAccent))),
                      if (notice != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(notice!, style: const TextStyle(color: Lune.green))),
                      const SizedBox(height: 20),
                      FilledButton(onPressed: busy ? null : submit, child: busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : Text(creating ? 'Create account' : 'Sign in')),
                      const SizedBox(height: 8),
                      TextButton(onPressed: busy ? null : () => setState(() { creating = !creating; error = null; }), child: Text(creating ? 'I already have an account' : 'New here? Create an account')),
                      if (!creating) TextButton(onPressed: () => launchUrl(Uri.parse('$kBaseUrl/signin'), mode: LaunchMode.externalApplication), child: const Text('Forgot password or wallet sign-in? Use the website', style: TextStyle(color: Lune.faint))),
                    ]),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
}

/// Lune is for adults: a date of birth is recorded once before anything else.
class AgeScreen extends StatefulWidget {
  const AgeScreen({super.key});
  @override
  State<AgeScreen> createState() => _AgeScreenState();
}

class _AgeScreenState extends State<AgeScreen> {
  DateTime? date;
  bool busy = false;

  @override
  Widget build(BuildContext context) {
    final session = context.watch<Session>();
    final underage = session.ageStatus == 'underage';
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Icon(Icons.cake_outlined, size: 48, color: Lune.c300),
            const SizedBox(height: 16),
            Text(underage ? 'Lune is for adults' : 'Your date of birth', textAlign: TextAlign.center, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Text(underage ? 'Lune is only for members aged 18 and over.' : 'Lune is only for members aged 18 and over. It’s recorded once and never shown to anyone.',
                textAlign: TextAlign.center, style: const TextStyle(color: Lune.muted)),
            const SizedBox(height: 24),
            if (!underage) ...[
              OutlinedButton(
                onPressed: () async {
                  final now = DateTime.now();
                  final picked = await showDatePicker(context: context, firstDate: DateTime(1900), lastDate: now, initialDate: DateTime(now.year - 20, now.month, now.day));
                  if (picked != null) setState(() => date = picked);
                },
                child: Text(date == null ? 'Choose your date of birth' : '${date!.day}/${date!.month}/${date!.year}'),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: date == null || busy ? null : () async {
                  setState(() => busy = true);
                  await attempt(context, () => session.confirmAge(date!));
                  if (mounted) setState(() => busy = false);
                },
                child: const Text('Continue'),
              ),
            ],
            TextButton(onPressed: session.signOut, child: const Text('Sign out')),
          ]),
        ),
      ),
    );
  }
}
