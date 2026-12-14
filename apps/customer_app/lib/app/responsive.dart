import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';

/// Screen sizes. Phone up to 600, tablet up to 1024, then laptop / desktop.
/// The app fills the whole screen everywhere: on a laptop the shop pages spread into more columns instead of
/// staying a narrow phone strip in the middle.
abstract final class Breaks {
  /// From this width the top bar (logo, search, menu) replaces the bottom bar, like a website.
  static const wide = 900.0;
  /// Shop pages never stretch wider than this (very wide monitors get a little margin).
  static const maxContent = 1440.0;
  /// Forms and order pages: a comfortable reading width, centred on a big screen.
  static const form = 760.0;
}

extension ScreenSize on BuildContext {
  double get screenWidth => MediaQuery.sizeOf(this).width;
  bool get isWide => screenWidth >= Breaks.wide;
}

/// Side padding that grows with the screen.
double pagePadding(double width) => width >= 1200 ? 32 : width >= 600 ? 24 : 16;

/// How many box tiles fit in one row at this width (phone 3, then up to 8 on a big monitor).
int tileColumns(double width, {double tile = 150, int min = 3, int max = 8}) =>
    (width / tile).floor().clamp(min, max);

/// Centres [child] and keeps it at most [maxWidth] wide, with padding that suits the screen.
class ContentWidth extends StatelessWidget {
  const ContentWidth({super.key, required this.child, this.maxWidth = Breaks.maxContent, this.padded = false});
  final Widget child;
  final double maxWidth;
  final bool padded;
  @override
  Widget build(BuildContext context) => Center(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxWidth),
          child: padded ? Padding(padding: EdgeInsets.symmetric(horizontal: pagePadding(context.screenWidth)), child: child) : child,
        ),
      );
}

/// A form or order page (login, nuskha, bill, tracking ...). On a phone it is the page itself; on a laptop it sits
/// as a clean white sheet in the middle, with the page colour around it.
class FormPage extends StatelessWidget {
  const FormPage({super.key, required this.child, this.maxWidth = Breaks.form});
  final Widget child;
  final double maxWidth;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        if (c.maxWidth <= maxWidth + 48) return child;
        return ColoredBox(
          color: SkColors.screen,
          child: Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: maxWidth),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: SkColors.line),
                    boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 24, offset: Offset(0, 8))],
                  ),
                  child: ClipRRect(borderRadius: BorderRadius.circular(18), child: child),
                ),
              ),
            ),
          ),
        );
      });
}

/// A grid whose number of columns follows the screen width; it sits inside a scrolling list.
class AutoGrid extends StatelessWidget {
  const AutoGrid({
    super.key, required this.children, this.tile = 150, this.min = 3, this.max = 8, this.aspect = 1, this.gap = 12, this.extentHeight,
  });
  final List<Widget> children;
  /// Rough width of one tile; more tiles fit on a wider screen.
  final double tile;
  final int min;
  final int max;
  /// Width / height of a tile (ignored when [extentHeight] is set).
  final double aspect;
  final double gap;
  /// Fixed tile height instead of an aspect ratio (cards with text that must never be cut).
  final double? extentHeight;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        final cols = tileColumns(c.maxWidth, tile: tile, min: min, max: max);
        return GridView(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          padding: EdgeInsets.zero,
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: cols,
            mainAxisSpacing: gap,
            crossAxisSpacing: gap,
            childAspectRatio: aspect,
            mainAxisExtent: extentHeight,
          ),
          children: children,
        );
      });
}

/// Side padding for a full-width scrolling page: normal padding on small screens, and on very wide screens enough
/// to keep the content at most [maxWidth] wide (the scroll bar stays at the screen edge).
EdgeInsets pageInsets(double width, {double maxWidth = Breaks.maxContent, double top = 12, double bottom = 24}) {
  final side = width - 2 * pagePadding(width) > maxWidth ? (width - maxWidth) / 2 : pagePadding(width);
  return EdgeInsets.fromLTRB(side, top, side, bottom);
}
