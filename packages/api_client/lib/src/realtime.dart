import 'dart:async';

import 'package:socket_io_client/socket_io_client.dart' as io;

import 'models.dart';

/// A token that never goes stale across reconnects: ask the app each time.
typedef TokenProvider = Future<String?> Function();

/// The live-trip event source the screens depend on. One interface so tests
/// can stub the socket without touching the screen logic.
abstract class TripEvents {
  Stream<TripEvent> get events;
  Future<void> subscribe(String tripId);
  Future<void> dispose();
}

/// The realtime trip channel: Socket.IO, namespace `/rt`, JWT in the handshake.
///
/// The core refuses a socket without a valid access token, so [connect]
/// fetches the token through [tokenProvider] first. On every (re)connect the
/// current trip is re-subscribed automatically — a tunnel, a dead spot or a
/// suspended app cannot silently drop the stream.
class TripChannel implements TripEvents {
  TripChannel({required this.baseUrl, required this.tokenProvider});

  final Uri baseUrl;
  final TokenProvider tokenProvider;
  io.Socket? _socket;
  String? _tripId;
  final _events = StreamController<TripEvent>.broadcast();
  final _connection = StreamController<bool>.broadcast();

  /// Live trip events, from the server, numbered and replayable.
  Stream<TripEvent> get events => _events.stream;

  /// true when connected, false when not.
  Stream<bool> get connected => _connection.stream;

  /// Subscribes to a trip. Replaces any previous subscription.
  Future<void> subscribe(String tripId) async {
    _tripId = tripId;
    await _ensureConnected();
    _emitSubscribe();
  }

  Future<void> _ensureConnected() async {
    if (_socket != null && _socket!.connected) return;
    await connect();
  }

  Future<void> connect() async {
    final token = await tokenProvider();
    if (token == null) return;
    _socket?.dispose();
    final socket = io.io(
      '$baseUrl/rt',
      io.OptionBuilder()
          .setTransports(['websocket'])
          .setAuth({'token': token})
          .enableReconnection()
          .build(),
    );
    _socket = socket;
    socket.onConnect((_) {
      _connection.add(true);
      _emitSubscribe();
    });
    socket.onDisconnect((_) => _connection.add(false));
    socket.on('trip:event', (data) {
      if (data is Map<String, dynamic>) {
        final raw = data;
        _events.add(
          TripEvent(
            seq: raw['seq'] as int? ?? 0,
            type: raw['type'] as String? ?? 'unknown',
            tripId: raw['tripId'] as String? ?? _tripId ?? '',
            raw: raw,
          ),
        );
      }
    });
  }

  void _emitSubscribe() {
    final socket = _socket;
    final tripId = _tripId;
    if (socket != null && socket.connected && tripId != null) {
      socket.emit('trip:subscribe', {'tripId': tripId});
    }
  }

  /// Stops listening. The app calls this when the trip screen closes.
  Future<void> dispose() async {
    _tripId = null;
    _socket?.dispose();
    _socket = null;
    await _events.close();
    await _connection.close();
  }
}
