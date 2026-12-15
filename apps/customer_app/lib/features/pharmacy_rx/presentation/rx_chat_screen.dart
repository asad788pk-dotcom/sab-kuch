import 'dart:async';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';
import 'package:cross_file/cross_file.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';
import '../../photos/photo_chat.dart';
import '../data/rx_repository.dart' show RxPhoto;
import '../domain/models.dart';

/// Chat with one pharmacy about this prescription: type, or tap the mic to record a voice message
/// and tap again to send. New messages arrive every 3 seconds.
class RxChatScreen extends ConsumerStatefulWidget {
  const RxChatScreen(
      {super.key,
      required this.requestId,
      required this.storeId,
      this.storeName});
  final String requestId, storeId;
  final String? storeName;
  @override
  ConsumerState<RxChatScreen> createState() => _RxChatScreenState();
}

class _RxChatScreenState extends ConsumerState<RxChatScreen> {
  final _text = TextEditingController();
  final _scroll = ScrollController();
  final _rec = AudioRecorder();
  final _player = AudioPlayer();
  List<ChatMessage> _msgs = [];
  String? _error, _playing;
  bool _busy = false;
  DateTime? _recStarted;
  Timer? _poll, _tick;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 3), (_) => _load());
    _player.onPlayerComplete
        .listen((_) => mounted ? setState(() => _playing = null) : null);
  }

  @override
  void dispose() {
    _poll?.cancel();
    _tick?.cancel();
    _rec.dispose();
    _player.dispose();
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final m = await ref
          .read(rxRepositoryProvider)
          .chat(widget.requestId, widget.storeId);
      if (!mounted) return;
      final grew = m.length != _msgs.length;
      setState(() {
        _msgs = m;
        _error = null;
      });
      if (grew) _toEnd();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients)
          _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });

  Future<void> _photo() async {
    final picked = await pickPhotos(context, max: 4);
    for (final p in picked) {
      await _send(photo: RxPhoto(p.name, p.bytes, p.mimeType));
    }
  }

  Future<void> _send(
      {String? text, List<int>? audio, String? mime, int? sec, RxPhoto? photo}) async {
    setState(() => _busy = true);
    try {
      final m = await ref.read(rxRepositoryProvider).say(
          widget.requestId, widget.storeId,
          text: text,
          audio: audio == null ? null : Uint8List.fromList(audio),
          audioMime: mime,
          audioSec: sec,
          photo: photo);
      if (!mounted) return;
      setState(() {
        if (!_msgs.any((x) => x.id == m.id)) _msgs = [..._msgs, m];
        if (text != null) _text.clear();
      });
      _toEnd();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _mic() async {
    if (_recStarted != null) {
      final started = _recStarted!;
      _tick?.cancel();
      final path = await _rec.stop();
      setState(() => _recStarted = null);
      if (path == null) return;
      final bytes = await XFile(path).readAsBytes();
      final sec = DateTime.now().difference(started).inSeconds.clamp(1, 600);
      await _send(
          audio: bytes, mime: kIsWeb ? 'audio/webm' : 'audio/mp4', sec: sec);
      return;
    }
    if (!await _rec.hasPermission()) {
      setState(() => _error = tx('Allow the microphone, then tap again.', 'مائیک کی اجازت دیں، پھر دوبارہ دبائیں۔'));
      return;
    }
    final path = kIsWeb
        ? ''
        : '${(await getTemporaryDirectory()).path}/voice-${DateTime.now().millisecondsSinceEpoch}.m4a';
    await _rec.start(
        RecordConfig(
            encoder: kIsWeb ? AudioEncoder.opus : AudioEncoder.aacLc,
            numChannels: 1),
        path: path);
    setState(() => _recStarted = DateTime.now());
    _tick = Timer.periodic(const Duration(milliseconds: 500), (_) {
      if (!mounted) return;
      setState(() {});
      if (_recStarted != null &&
          DateTime.now().difference(_recStarted!).inSeconds >= 120)
        _mic(); // 2 minutes at most
    });
  }

  Future<void> _play(ChatMessage m) async {
    if (_playing == m.id) {
      await _player.stop();
      setState(() => _playing = null);
      return;
    }
    final url =
        m.audioUrl!.startsWith('/') ? '$apiBase${m.audioUrl}' : m.audioUrl!;
    setState(() => _playing = m.id);
    await _player.play(UrlSource(url));
  }

  @override
  Widget build(BuildContext context) {
    final recording = _recStarted != null;
    final recSec =
        recording ? DateTime.now().difference(_recStarted!).inSeconds : 0;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(widget.storeName ?? tx('Chat with pharmacy', 'فارمیسی سے بات'),
              maxLines: 1, overflow: TextOverflow.ellipsis),
          Text(tx('Pharmacist · Chat', 'فارماسسٹ · چیٹ'),
              style: TextStyle(fontSize: 12, color: Colors.black54)),
        ]),
      ),
      body: Column(children: [
        Container(
          width: double.infinity,
          color: const Color(0xFFE8EFFC),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.lock_outline, size: 18, color: Color(0xFF2456C9)),
                SizedBox(width: 8),
                Expanded(
                  child: Text(
                      tx('Talk only about medicine. Do not write your number, CNIC or payment details in the chat.', 'صرف دوائی کی بات کریں۔ اپنا نمبر، شناختی کارڈ یا ادائیگی کی تفصیل چیٹ میں نہ لکھیں۔'),
                      style: TextStyle(color: Color(0xFF2456C9), fontSize: 13)),
                ),
              ]),
        ),
        Expanded(
          child: _msgs.isEmpty
              ? Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                        tx('Ask the pharmacy: how much medicine you need, the full course or less, or anything else. Type, tap the mic, or send a photo of the medicine box.', 'فارمیسی سے پوچھیں: کتنی دوائی چاہیے، پورا کورس یا کم، یا کوئی اور بات۔ لکھیں، مائیک دبائیں، یا دوائی کے ڈبے کی تصویر بھیجیں۔'),
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.black54)),
                  ),
                )
              : ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.all(12),
                  itemCount: _msgs.length,
                  itemBuilder: (_, i) => _Bubble(
                      m: _msgs[i],
                      playing: _playing == _msgs[i].id,
                      onPlay: () => _play(_msgs[i])),
                ),
        ),
        if (_error != null)
          Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text(_error!,
                  style:
                      TextStyle(color: Theme.of(context).colorScheme.error))),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
            child: Row(children: [
              if (!recording)
                IconButton(
                  tooltip: tx('Send photo', 'تصویر بھیجیں'),
                  onPressed: _busy ? null : _photo,
                  icon: const Icon(Icons.add_a_photo_outlined),
                ),
              Expanded(
                child: recording
                    ? Text(
                        tx('Recording… $recSec s  (tap again to send)', 'ریکارڈ ہو رہا ہے… $recSec s  (بھیجنے کے لیے دوبارہ دبائیں)'),
                        style: const TextStyle(
                            color: SkColors.brand, fontWeight: FontWeight.w700))
                    : TextField(
                        controller: _text,
                        minLines: 1,
                        maxLines: 4,
                        textInputAction: TextInputAction.send,
                        onSubmitted: (v) => v.trim().isEmpty || _busy
                            ? null
                            : _send(text: v.trim()),
                        decoration:
                            InputDecoration(labelText: tx('Write a message', 'پیغام لکھیں')),
                      ),
              ),
              const SizedBox(width: 6),
              IconButton.filledTonal(
                tooltip: recording ? tx('Send voice', 'آواز بھیجیں') : tx('Record voice', 'آواز ریکارڈ کریں'),
                onPressed: _busy ? null : _mic,
                icon: Icon(recording ? Icons.send : Icons.mic),
                style: recording
                    ? IconButton.styleFrom(
                        backgroundColor: SkColors.brand,
                        foregroundColor: Colors.white)
                    : null,
              ),
              if (!recording)
                IconButton.filled(
                  tooltip: tx('Send', 'بھیجیں'),
                  onPressed: _busy
                      ? null
                      : () => _text.text.trim().isEmpty
                          ? null
                          : _send(text: _text.text.trim()),
                  icon: const Icon(Icons.send),
                ),
            ]),
          ),
        ),
      ]),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.m, required this.playing, required this.onPlay});
  final ChatMessage m;
  final bool playing;
  final VoidCallback onPlay;

  @override
  Widget build(BuildContext context) {
    final mine = m.fromMe;
    final fg = mine ? Colors.white : Colors.black87;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
        constraints: const BoxConstraints(maxWidth: 300),
        decoration: BoxDecoration(
            color: mine ? SkColors.plum : Colors.white,
            borderRadius: BorderRadius.circular(16)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (m.imageUrl != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: GestureDetector(
                onTap: () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => PhotoFullScreen(url: fileUrl(m.imageUrl!)))),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Image.network(fileUrl(m.imageUrl!),
                      width: 240, height: 180, fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => Text(tx('Photo did not open', 'تصویر نہیں کھلی'))),
                ),
              ),
            ),
          if (m.body != null)
            Text(m.body!, style: TextStyle(color: fg, fontSize: 15)),
          if (m.audioUrl != null)
            InkWell(
              onTap: onPlay,
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(playing ? Icons.stop_circle : Icons.play_circle,
                    color: mine ? Colors.white : SkColors.brand, size: 32),
                const SizedBox(width: 6),
                Text(tx("Voice ${m.audioSec ?? ''} s", "آواز ${m.audioSec ?? ''} s"),
                    style: TextStyle(color: fg, fontWeight: FontWeight.w600)),
              ]),
            ),
          const SizedBox(height: 2),
          Text(
              tx("${mine ? 'You' : 'Pharmacy'} · ${TimeOfDay.fromDateTime(m.at).format(context)}", "${mine ? 'آپ' : 'فارمیسی'} · ${TimeOfDay.fromDateTime(m.at).format(context)}"),
              style: TextStyle(
                  color: mine ? Colors.white60 : Colors.black45, fontSize: 11)),
        ]),
      ),
    );
  }
}
