import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Short "why trust us" lines with an icon each, for the login screens.
class SkTrustPoints extends StatelessWidget {
  const SkTrustPoints({super.key, required this.points, this.dark = false});
  final List<(IconData, String)> points;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    final fg = dark ? Colors.white : Colors.black87;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final (icon, text) in points)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(
              children: [
                Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(
                    color: dark
                        ? Colors.white12
                        : SkColors.brand.withValues(alpha: 0.1),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    icon,
                    size: 18,
                    color: dark ? Colors.white : SkColors.brand,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    text,
                    style: TextStyle(color: fg, fontSize: 14.5),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
