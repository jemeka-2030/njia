import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';

/// Phone + code sign-in. Outside production the code is fixed (4747 in dev).
class SignInScreen extends StatefulWidget {
  const SignInScreen({
    super.key,
    required this.session,
    required this.mood,
    required this.onSignedIn,
  });

  final AppSession session;
  final NjiaMood mood;
  final void Function() onSignedIn;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  final _invite = TextEditingController();
  bool _stagePhone = true;
  bool _inviteWanted = false;
  bool _busy = false;
  String? _error;

  Future<void> _send() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_stagePhone) {
        await widget.session.api.requestOtp(
          _phone.text,
          inviteCode: _invite.text,
        );
        setState(() => _stagePhone = false);
      } else {
        final s = await widget.session.api.verifyOtp(
          phone: _phone.text,
          code: _code.text,
          deviceId: 'passenger-android',
        );
        await widget.session.signIn(s.user, s.tokens);
        widget.onSignedIn();
      }
    } on ApiException catch (e) {
      // The pilot's gate: the core asks for an invitation, the field appears.
      if (e.code == 'INVITE_REQUIRED' || e.code == 'INVALID_INVITE') {
        setState(() => _inviteWanted = true);
      }
      setState(() => _error = e.message);
    } on NetworkException catch (e) {
      setState(() => _error = 'Cannot reach Njia: ${e.message}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _phone.dispose();
    _code.dispose();
    _invite.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            child: ConstrainedBox(
              constraints: const BoxConstraints(
                maxWidth: Wayline.layoutMaxTextWidth,
              ),
              child: Padding(
                padding: const EdgeInsets.all(Wayline.spaceXl),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Njia',
                      style: t.displayLarge?.copyWith(color: p.ribbon),
                    ),
                    const SizedBox(height: Wayline.spaceSm),
                    Text(
                      "Know the way. Know the price. Know who's driving.",
                      style: t.bodyLarge?.copyWith(color: p.textSecondary),
                    ),
                    const SizedBox(height: Wayline.space3xl),
                    TextField(
                      controller: _phone,
                      enabled: _stagePhone,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'Phone number',
                        hintText: '0712 345 678',
                      ),
                    ),
                    if (_inviteWanted && _stagePhone) ...[
                      const SizedBox(height: Wayline.spaceMd),
                      TextField(
                        controller: _invite,
                        decoration: const InputDecoration(
                          labelText: 'Invite code',
                          hintText: 'From whoever invited you',
                        ),
                      ),
                    ],
                    if (!_stagePhone) ...[
                      const SizedBox(height: Wayline.spaceMd),
                      TextField(
                        controller: _code,
                        keyboardType: TextInputType.number,
                        maxLength: 4,
                        decoration: const InputDecoration(
                          labelText: '4-digit code',
                          counterText: '',
                        ),
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: Wayline.spaceMd),
                      Text(
                        _error!,
                        style: t.bodyMedium?.copyWith(color: p.emergency),
                      ),
                    ],
                    const SizedBox(height: Wayline.spaceXl),
                    FilledButton(
                      onPressed: _busy ? null : _send,
                      child: Text(
                        _busy
                            ? 'One moment…'
                            : _stagePhone
                            ? 'Send code'
                            : 'Verify',
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
