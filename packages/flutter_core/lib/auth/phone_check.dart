/// Pakistani mobile number check on the phone itself, so a short or long number gets a clear message
/// at once (the server checks again). Accepts 03xxxxxxxxx, 923xxxxxxxxx and +923xxxxxxxxx.
String? phoneProblem(String input) {
  final d = input.replaceAll(RegExp(r'\D'), '');
  final local = d.startsWith('92') ? '0${d.substring(2)}' : d;
  if (RegExp(r'^03\d{9}$').hasMatch(local)) return null;
  if (local.isEmpty) return 'Mobile number likhein, jaise 03001234567.';
  if (!local.startsWith('03')) return 'Number 03 se shuru hota hai, jaise 03001234567.';
  return 'Number 11 hindson ka hota hai (jaise 03001234567). Aap ne ${local.length} likhe hain.';
}

/// Small counter under the number field: "7 / 11".
String? phoneCounter(String input) {
  final d = input.replaceAll(RegExp(r'\D'), '');
  if (d.isEmpty || d.startsWith('92')) return null;
  return d.length == 11 ? null : '${d.length} / 11 hindsay';
}
