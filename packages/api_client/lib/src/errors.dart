/// One error from the core, in its standard envelope:
/// `{ error: { code, message, details? }, status }`.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message, [this.details]);

  final int status;
  final String code;
  final String message;
  final Object? details;

  bool get isAuthError => status == 401;

  @override
  String toString() => 'ApiException($status $code): $message';
}

/// The core could not be reached or answered something that is not the envelope.
class NetworkException implements Exception {
  NetworkException(this.message);

  final String message;

  @override
  String toString() => 'NetworkException: $message';
}
