import 'dart:async';
import 'dart:math' as math;

import 'package:njia_api_client/njia_api_client.dart';

/// Where the driver is. Phase 5 ships a scripted source so the whole dispatch
/// pipeline runs on a device without platform GPS; Phase 7 swaps in the real
/// one behind this same interface and adds batching, battery savers and
/// spoof detection on the server side.
abstract class LocationSource {
  /// The next point to send, in the order they will be sent.
  LocationPoint next();
}

/// Drifts around the Nairobi CBD: plausible, moving, never teleporting.
class MockLocationSource implements LocationSource {
  MockLocationSource([
    this._lat = -1.2921,
    this._lng = 36.8219,
    this._heading = 45,
  ]);

  double _lat;
  double _lng;
  double _heading;
  final _rng = math.Random();

  @override
  LocationPoint next() {
    _heading = (_heading + (_rng.nextDouble() - 0.5) * 60 + 360) % 360;
    final rad = _heading * math.pi / 180;
    // ~8 m per 10 s tick — a walking-pace drift, well inside the teleport guard.
    const step = 0.00008;
    _lat += step * math.cos(rad);
    _lng += step * math.sin(rad);
    return LocationPoint(
      lat: _lat,
      lng: _lng,
      at: DateTime.now(),
      speedMps: 5 + _rng.nextDouble() * 5,
      headingDeg: _heading,
    );
  }
}

/// Sends the driver's position while online: every 10 s idle, every 5 s on a
/// live trip. Points that fail to reach the core are kept and retried once —
/// a short dead spot loses no coverage.
class LocationSender {
  LocationSender({
    required this.send,
    required this.source,
    this.onForcedOffline,
  });

  final Future<int> Function(List<LocationPoint> points) send;
  final LocationSource source;
  final void Function(String reason)? onForcedOffline;

  Timer? _idleTimer;
  Timer? _tripTimer;
  final _queue = <LocationPoint>[];

  /// Online but not on a trip: the 10 s cadence.
  void startIdle() {
    _idleTimer?.cancel();
    _idleTimer = Timer.periodic(const Duration(seconds: 10), (_) => _flush());
  }

  void stopIdle() => _idleTimer?.cancel();

  /// On a trip: the 5 s cadence the passenger's "arriving in" depends on.
  void startTrip() {
    _tripTimer?.cancel();
    _tripTimer = Timer.periodic(const Duration(seconds: 5), (_) => _flush());
  }

  void stopTrip() => _tripTimer?.cancel();

  Future<void> _flush() async {
    _queue.add(source.next());
    final batch = List<LocationPoint>.from(_queue);
    try {
      final accepted = await send(batch);
      if (accepted < batch.length) {
        // Rejected points (stale, bad clock) are dropped, not retried forever.
        _queue.removeRange(0, batch.length);
      } else {
        _queue.removeRange(0, batch.length);
      }
    } on ApiException catch (e) {
      if (e.code == 'REST_LOCKED' ||
          e.code == 'FORCED_OFFLINE' ||
          e.code == 'DRIVER_INELIGIBLE') {
        onForcedOffline?.call(e.message);
      }
      // Unreachable core: keep at most the last minute of points.
      while (_queue.length > 12) {
        _queue.removeAt(0);
      }
    } on NetworkException {
      while (_queue.length > 12) {
        _queue.removeAt(0);
      }
    }
  }

  void dispose() {
    _idleTimer?.cancel();
    _tripTimer?.cancel();
  }
}
