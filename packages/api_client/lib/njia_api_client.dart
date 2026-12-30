/// The Njia platform-core client: typed HTTP plus the realtime trip channel.
///
/// Apps point one [NjiaApi] at the core and never talk raw JSON. Tokens are
/// held by the caller (the app persists them); this client refreshes them
/// when the core says they have expired and reports the new pair back.
library;

export 'src/api_client.dart';
export 'src/errors.dart';
export 'src/models.dart';
export 'src/realtime.dart';
