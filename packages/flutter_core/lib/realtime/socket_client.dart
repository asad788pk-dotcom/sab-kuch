import 'package:socket_io_client/socket_io_client.dart' as io;

/// Connects to the /rt namespace. Event names match packages/shared/src/events.ts.
class SocketClient {
  SocketClient(this.baseUrl);
  final String baseUrl;
  io.Socket? _s;

  /// The live socket once [connect] has run, else null.
  io.Socket? get socket => _s;

  /// True while the socket is actually connected (not just created).
  bool get connected => _s?.connected ?? false;

  io.Socket connect(String accessToken) {
    _s ??= io.io('$baseUrl/rt', io.OptionBuilder()
        .setTransports(['websocket'])
        .setAuth({'token': accessToken})
        .enableReconnection()
        .build());
    return _s!;
  }

  void sendRiderLocation(double lat, double lng, {double? heading, String? orderId}) =>
      _s?.emit('rider.location', {'lat': lat, 'lng': lng, 'heading': heading, 'orderId': orderId});

  void respondToOffer(String offerId, bool accept, void Function(dynamic) ack) =>
      _s?.emitWithAck('dispatch.respond', {'offerId': offerId, 'accept': accept}, ack: ack);

  void subscribeOrder(String orderId) => _s?.emit('order.subscribe', {'orderId': orderId});
}
