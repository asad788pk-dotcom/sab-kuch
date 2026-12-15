import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/config.dart';
import '../../app/providers.dart';

/// Photos and text between the customer and a business ("tasveer bhejein"), about:
///   booking : a service job ("yeh mera nalka hai"),   `/chat/booking/<bookingId>`
///   order   : an order ("isi rang ka chahiye"),         `/chat/order/<orderId>`
///   shop    : a question before ordering,                `/chat/shop/<shopId>`
/// A message can carry text, a photo (camera, gallery / computer files, a picture saved from the internet)
/// and an internet link (e.g. the page where the customer saw the thing).

class PhotoMessage {
  PhotoMessage.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        fromMe = j['sender'] == 'customer',
        fromOffice = j['sender'] == 'office',
        body = j['body'] as String?,
        imageUrl = j['image_url'] as String?,
        linkUrl = j['link_url'] as String?,
        at = DateTime.tryParse('${j['created_at']}')?.toLocal() ?? DateTime.now();
  final String id;
  final bool fromMe, fromOffice;
  final String? body, imageUrl, linkUrl;
  final DateTime at;
}

class PhotoThread {
  PhotoThread(this.title, this.subtitle, this.messages);
  final String title;
  final String? subtitle;
  final List<PhotoMessage> messages;
}

/// A picture the customer picked, ready to send.
class PickedPhoto {
  PickedPhoto(this.name, this.bytes, this.mimeType);
  final String name;
  final Uint8List bytes;
  final String mimeType;
}

class PhotoChatRepository {
  PhotoChatRepository(this._api);
  final ApiClient _api;

  Future<PhotoThread> read(String topic, String id) async {
    final r = await _api.dio.get('/chat/$topic/$id');
    final j = Map<String, dynamic>.from(r.data as Map);
    final t = Map<String, dynamic>.from(j['thread'] as Map);
    return PhotoThread('${t['title'] ?? ''}', t['subtitle'] as String?,
        [for (final m in j['messages'] as List) PhotoMessage.fromJson(Map<String, dynamic>.from(m as Map))]);
  }

  Future<PhotoMessage> send(String topic, String id, {String? text, PickedPhoto? photo, String? link}) async {
    final form = FormData.fromMap({
      if (text != null && text.isNotEmpty) 'body': text,
      if (link != null && link.isNotEmpty) 'link': link,
      if (photo != null) 'photo': MultipartFile.fromBytes(photo.bytes, filename: photo.name, contentType: DioMediaType.parse(photo.mimeType)),
    });
    final r = await _api.dio.post('/chat/$topic/$id', data: form);
    return PhotoMessage.fromJson(Map<String, dynamic>.from(r.data as Map));
  }

  /// A 30-minute link to the printable bill (kind: order, group, booking).
  Future<String> billLink(String kind, String id) async {
    final r = await _api.dio.get('/bills/$kind/$id/link');
    return fileUrl('${(r.data as Map)['url']}');
  }
}

final photoChatRepositoryProvider = Provider<PhotoChatRepository>((ref) => PhotoChatRepository(ref.watch(apiClientProvider)));

/// Pictures the server sends are photo files only. Anything else the phone says it is goes as JPEG.
String _photoMime(XFile f) {
  final m = f.mimeType ?? '';
  if (m == 'image/png' || m == 'image/webp' || m == 'image/jpeg') return m;
  final n = f.name.toLowerCase();
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

/// Camera or gallery / computer files. Shrunk to at most 2000 px so it sends fast on mobile data.
/// A picture from the internet: save it to the phone first (press and hold it, "Download image"), then pick
/// it from the gallery; or send the page's link with the link button.
Future<List<PickedPhoto>> pickPhotos(BuildContext context, {int max = 4}) async {
  final src = await showModalBottomSheet<ImageSource>(
    context: context,
    showDragHandle: true,
    builder: (c) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(
          leading: const Icon(Icons.photo_camera_outlined),
          title: Text(tx('Take a photo with the camera', 'کیمرے سے تصویر کھینچیں')),
          onTap: () => Navigator.pop(c, ImageSource.camera),
        ),
        ListTile(
          leading: const Icon(Icons.photo_library_outlined),
          title: Text(kIsWeb ? tx('Choose a photo from gallery / computer', 'گیلری / کمپیوٹر سے تصویر چنیں') : tx('Choose a photo from gallery', 'گیلری سے تصویر چنیں')),
          subtitle: Text(tx('Picture from the internet: save it first, then choose it here', 'انٹرنیٹ والی تصویر: پہلے اسے محفوظ کریں، پھر یہاں سے چنیں')),
          onTap: () => Navigator.pop(c, ImageSource.gallery),
        ),
      ]),
    ),
  );
  if (src == null) return const [];
  final picker = ImagePicker();
  final files = src == ImageSource.camera
      ? [if (await picker.pickImage(source: src, imageQuality: 85, maxWidth: 2000) case final f?) f]
      : max <= 1
          ? [if (await picker.pickImage(source: src, imageQuality: 85, maxWidth: 2000) case final f?) f]
          : await picker.pickMultiImage(imageQuality: 85, maxWidth: 2000);
  return [for (final f in files.take(max)) PickedPhoto(f.name, await f.readAsBytes(), _photoMime(f))];
}

/// Opens an internet link or a bill in the browser (on a computer: a new tab).
Future<void> openOutside(String url) async {
  final u = Uri.tryParse(url);
  if (u == null || !(u.scheme == 'https' || u.scheme == 'http')) return;
  await launchUrl(u, mode: kIsWeb ? LaunchMode.platformDefault : LaunchMode.externalApplication, webOnlyWindowName: '_blank');
}

/// "Bill print karein": opens the printable bill; the browser's print screen also has "Save as PDF".
class PrintBillButton extends ConsumerStatefulWidget {
  const PrintBillButton({super.key, required this.kind, required this.id, this.label});
  final String kind, id;
  final String? label;
  @override
  ConsumerState<PrintBillButton> createState() => _PrintBillButtonState();
}

class _PrintBillButtonState extends ConsumerState<PrintBillButton> {
  bool _busy = false;
  @override
  Widget build(BuildContext context) => OutlinedButton.icon(
        icon: _busy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.print_outlined),
        label: Text(widget.label ?? tx('Print bill / PDF', 'بل پرنٹ / PDF')),
        onPressed: _busy
            ? null
            : () async {
                setState(() => _busy = true);
                try {
                  await openOutside(await ref.read(photoChatRepositoryProvider).billLink(widget.kind, widget.id));
                } catch (e) {
                  if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
                } finally {
                  if (mounted) setState(() => _busy = false);
                }
              },
      );
}

/// Button that opens the photo chat ("Tasveer / baat").
class PhotoChatButton extends StatelessWidget {
  const PhotoChatButton({super.key, required this.topic, required this.id, required this.label, this.filled = false, this.draft});
  final String topic, id, label;
  final bool filled;
  /// Words already typed in the message box (e.g. "Panadol ki qeemat kya hai?"); the customer can change them.
  final String? draft;
  void _go(BuildContext context) =>
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => PhotoChatScreen(topic: topic, id: id, draft: draft)));
  @override
  Widget build(BuildContext context) => filled
      ? FilledButton.icon(icon: const Icon(Icons.add_a_photo_outlined), label: Text(label), onPressed: () => _go(context))
      : OutlinedButton.icon(icon: const Icon(Icons.add_a_photo_outlined), label: Text(label), onPressed: () => _go(context));
}

class PhotoChatScreen extends ConsumerStatefulWidget {
  const PhotoChatScreen({super.key, required this.topic, required this.id, this.draft});
  final String topic, id;
  final String? draft;
  @override
  ConsumerState<PhotoChatScreen> createState() => _PhotoChatScreenState();
}

class _PhotoChatScreenState extends ConsumerState<PhotoChatScreen> {
  final _text = TextEditingController();
  final _scroll = ScrollController();
  PhotoThread? _t;
  String? _error, _link;
  final List<PickedPhoto> _photos = [];
  bool _busy = false;
  Timer? _poll;

  static Map<String, String> get _hints => {
    'booking': tx('Send a photo of the problem (e.g. a leaking tap, a burnt switch). The worker will see it and come better prepared.', 'مسئلے کی تصویر بھیجیں (مثال: ٹپکتا نلکا، جلا ہوا سوئچ)۔ کام کرنے والا دیکھ کر بہتر تیاری سے آئے گا۔'),
    'order': tx('Send a photo of what you need or of the problem. The shop can answer from the photo.', 'جو چیز چاہیے یا جو مسئلہ ہے اس کی تصویر بھیجیں۔ دکان تصویر سے جواب دے سکتی ہے۔'),
    'shop': tx('Send a photo or internet link of what you need and ask: do you have it? how much is it?', 'جو چیز چاہیے اس کی تصویر یا انٹرنیٹ کا لنک بھیجیں اور پوچھیں: ہے؟ کتنے کی ہے؟'),
  };

  @override
  void initState() {
    super.initState();
    if (widget.draft != null) _text.text = widget.draft!;
    _load();
    _poll = Timer.periodic(const Duration(seconds: 4), (_) => _load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final t = await ref.read(photoChatRepositoryProvider).read(widget.topic, widget.id);
      if (!mounted) return;
      final grew = t.messages.length != (_t?.messages.length ?? 0);
      setState(() => (_t = t, _error = null));
      if (grew) _toEnd();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });

  Future<void> _addPhotos() async {
    final p = await pickPhotos(context, max: 4 - _photos.length);
    if (p.isNotEmpty && mounted) setState(() => _photos.addAll(p));
  }

  Future<void> _askLink() async {
    final c = TextEditingController(text: _link ?? '');
    final v = await showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        title: Text(tx('Internet link', 'انٹرنیٹ کا لنک')),
        content: TextField(
          controller: c,
          autofocus: true,
          keyboardType: TextInputType.url,
          decoration: InputDecoration(hintText: 'https://...', helperText: tx('Paste the link of the page where you saw the item', 'جس صفحے پر چیز دیکھی، اس کا لنک یہاں پیسٹ کریں')),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d), child: Text(tx('Back', 'واپس'))),
          FilledButton(onPressed: () => Navigator.pop(d, c.text.trim()), child: Text(tx('Add', 'لگائیں'))),
        ],
      ),
    );
    if (v == null || !mounted) return;
    setState(() => _link = v.isEmpty ? null : (v.startsWith('http') ? v : 'https://$v'));
  }

  Future<void> _send() async {
    final text = _text.text.trim();
    if (text.isEmpty && _photos.isEmpty && _link == null) return;
    setState(() => (_busy = true, _error = null));
    final repo = ref.read(photoChatRepositoryProvider);
    try {
      // The first message carries the text and the link; each further photo goes as its own message.
      final photos = [..._photos];
      await repo.send(widget.topic, widget.id, text: text, link: _link, photo: photos.isEmpty ? null : photos.first);
      for (final p in photos.skip(1)) {
        await repo.send(widget.topic, widget.id, photo: p);
      }
      if (!mounted) return;
      setState(() {
        _text.clear();
        _photos.clear();
        _link = null;
      });
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = _t;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t?.title.isNotEmpty == true ? t!.title : tx('Photo / chat', 'تصویر / بات'), maxLines: 1, overflow: TextOverflow.ellipsis),
          Text(t?.subtitle ?? tx('Photo, link or message', 'تصویر، لنک یا پیغام'), style: const TextStyle(fontSize: 12, color: Colors.black54)),
        ]),
      ),
      body: Column(children: [
        Container(
          width: double.infinity,
          color: const Color(0xFFE8EFFC),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Text(tx('Do not write your number, CNIC or payment details here.', 'اپنا نمبر، شناختی کارڈ یا ادائیگی کی تفصیل یہاں نہ لکھیں۔'),
              style: TextStyle(color: Color(0xFF2456C9), fontSize: 13)),
        ),
        Expanded(
          child: t == null && _error == null
              ? const Center(child: CircularProgressIndicator())
              : (t?.messages.isEmpty ?? true)
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(_hints[widget.topic] ?? '', textAlign: TextAlign.center, style: const TextStyle(color: Colors.black54)),
                      ),
                    )
                  : ListView.builder(
                      controller: _scroll,
                      padding: const EdgeInsets.all(12),
                      itemCount: t!.messages.length,
                      itemBuilder: (_, i) => PhotoBubble(m: t.messages[i], otherName: t.title),
                    ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ),
        if (_photos.isNotEmpty || _link != null)
          SizedBox(
            height: 76,
            child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(12, 8, 12, 0), children: [
              for (final p in _photos)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: Stack(children: [
                    ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.memory(p.bytes, width: 64, height: 64, fit: BoxFit.cover)),
                    Positioned(
                      right: 0,
                      top: 0,
                      child: InkWell(
                        onTap: () => setState(() => _photos.remove(p)),
                        child: const CircleAvatar(radius: 11, backgroundColor: Colors.black54, child: Icon(Icons.close, size: 14, color: Colors.white)),
                      ),
                    ),
                  ]),
                ),
              if (_link != null)
                InputChip(
                  avatar: const Icon(Icons.link, size: 18),
                  label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 200), child: Text(_link!, overflow: TextOverflow.ellipsis)),
                  onDeleted: () => setState(() => _link = null),
                ),
            ]),
          ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(8, 6, 12, 10),
            child: Row(children: [
              IconButton(tooltip: tx('Add photo', 'تصویر لگائیں'), onPressed: _busy || _photos.length >= 4 ? null : _addPhotos, icon: const Icon(Icons.add_a_photo_outlined)),
              IconButton(tooltip: tx('Internet link', 'انٹرنیٹ کا لنک'), onPressed: _busy ? null : _askLink, icon: const Icon(Icons.link)),
              Expanded(
                child: TextField(
                  controller: _text,
                  minLines: 1,
                  maxLines: 4,
                  textInputAction: TextInputAction.send,
                  onSubmitted: (_) => _busy ? null : _send(),
                  decoration: InputDecoration(labelText: tx('Write a message', 'پیغام لکھیں')),
                ),
              ),
              const SizedBox(width: 6),
              IconButton.filled(
                tooltip: tx('Send', 'بھیجیں'),
                onPressed: _busy ? null : _send,
                icon: _busy
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Icon(Icons.send),
              ),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// One message: its photo (tap for full screen), link (tap to open) and text.
class PhotoBubble extends StatelessWidget {
  const PhotoBubble({super.key, required this.m, required this.otherName});
  final PhotoMessage m;
  final String otherName;

  @override
  Widget build(BuildContext context) {
    final mine = m.fromMe;
    final fg = mine ? Colors.white : Colors.black87;
    final who = mine ? tx('You', 'آپ') : m.fromOffice ? tx('SAB KUCH office', 'SAB KUCH آفس') : otherName;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.fromLTRB(8, 8, 8, 6),
        constraints: const BoxConstraints(maxWidth: 300),
        decoration: BoxDecoration(color: mine ? SkColors.plum : Colors.white, borderRadius: BorderRadius.circular(16)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (m.imageUrl != null)
            GestureDetector(
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => PhotoFullScreen(url: fileUrl(m.imageUrl!)))),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Image.network(fileUrl(m.imageUrl!),
                    width: 260,
                    height: 200,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => Container(
                        width: 260, height: 80, color: Colors.black12, alignment: Alignment.center, child: Text(tx('Photo did not open', 'تصویر نہیں کھلی')))),
              ),
            ),
          if (m.linkUrl != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
              child: InkWell(
                onTap: () => openOutside(m.linkUrl!),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.link, size: 18, color: mine ? Colors.white70 : SkColors.brand),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(m.linkUrl!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: mine ? Colors.white : SkColors.brand, decoration: TextDecoration.underline)),
                  ),
                ]),
              ),
            ),
          if (m.body != null)
            Padding(padding: const EdgeInsets.fromLTRB(4, 6, 4, 0), child: Text(m.body!, style: TextStyle(color: fg, fontSize: 15))),
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
            child: Text('$who · ${TimeOfDay.fromDateTime(m.at).format(context)}',
                style: TextStyle(color: mine ? Colors.white60 : Colors.black45, fontSize: 11)),
          ),
        ]),
      ),
    );
  }
}

class PhotoFullScreen extends StatelessWidget {
  const PhotoFullScreen({super.key, required this.url});
  final String url;
  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black,
        appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white),
        body: Center(child: InteractiveViewer(maxScale: 5, child: Image.network(url))),
      );
}
