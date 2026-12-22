import 'dart:math';

import 'package:flutter/material.dart';

import '../geo.dart';
import '../models.dart';
import '../theme.dart';

/// The demo city drawn natively: streets, the planned route and three pins.
class CityMap extends StatelessWidget {
  const CityMap({
    super.key,
    required this.city,
    this.order,
    this.position,
    this.bottomInset = 0,
  });

  final City? city;
  final Order? order;
  final GeoPoint? position;
  final double bottomInset;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(
      size: Size.infinite,
      painter: _CityPainter(
        city,
        order,
        position,
        bottomInset,
        MediaQuery.paddingOf(context).top + 72,
      ),
    ),
  );
}

class _CityPainter extends CustomPainter {
  _CityPainter(this.city, this.order, this.position, this.bottom, this.top);

  final City? city;
  final Order? order;
  final GeoPoint? position;
  final double bottom;
  final double top;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = Tone.field);
    final map = city;
    if (map == null) return;
    final points = _focus(map);
    final area = Rect.fromLTRB(
      40,
      top + 40,
      size.width - 40,
      size.height - bottom - 24,
    );
    final box = points.fold(
      Rect.fromPoints(points.first, points.first),
      (r, p) => r.expandToInclude(Rect.fromPoints(p, p)),
    );
    final scale = min(
      1.4,
      min(
        area.width / max(box.width, 200),
        max(area.height, 80) / max(box.height, 200),
      ),
    );
    canvas.translate(area.center.dx, area.center.dy);
    canvas.scale(scale);
    canvas.translate(-box.center.dx, -box.center.dy);
    _streets(canvas, map);
    _route(canvas, map, scale);
  }

  List<Offset> _focus(City map) {
    final current = order;
    if (current == null) {
      return [
        Offset(map.gridX[3], map.gridY[2]),
        Offset(map.gridX[6], map.gridY[4]),
      ];
    }
    final here = position;
    return [
      for (final p
          in current.pickedUp && here != null
              ? [here, current.dest]
              : current.route)
        _offset(map, p),
    ];
  }

  Offset _offset(City map, GeoPoint p) {
    final point = project(map, p);
    return Offset(point.x, point.y);
  }

  void _streets(Canvas canvas, City map) {
    final casing = Paint()
      ..color = const Color(0xFFC6D0D8)
      ..strokeWidth = 22;
    final street = Paint()
      ..color = const Color(0xFFF8FAFC)
      ..strokeWidth = 18;
    const reach = 1200.0;
    for (final paint in [casing, street]) {
      for (var i = -3; i < map.gridX.length + 3; i++) {
        final x = _axis(map.gridX, i);
        canvas.drawLine(Offset(x, -reach), Offset(x, reach * 2), paint);
      }
      for (var j = -3; j < map.gridY.length + 3; j++) {
        final y = _axis(map.gridY, j);
        canvas.drawLine(Offset(-reach, y), Offset(reach * 2.5, y), paint);
      }
    }
    canvas.drawRect(
      const Rect.fromLTRB(-reach, 800, reach * 2.5, 920),
      Paint()..color = Tone.water,
    );
  }

  double _axis(List<double> grid, int i) {
    if (i < 0) return grid.first + i * 150;
    if (i >= grid.length) return grid.last + (i - grid.length + 1) * 150;
    return grid[i];
  }

  void _route(Canvas canvas, City map, double scale) {
    final current = order;
    if (current == null) return;
    final path = [for (final p in current.route) _offset(map, p)];
    final line = Paint()
      ..color = Tone.plate
      ..strokeWidth = 6 / scale
      ..strokeCap = StrokeCap.round;
    for (var i = 1; i < path.length; i++) {
      canvas.drawLine(path[i - 1], path[i], line);
    }
    _dot(canvas, path.first, scale, Tone.plate, 9);
    _dot(canvas, path.last, scale, Tone.plate, 11);
    _dot(canvas, path.last, scale, Tone.asphalt, 4);
    final here = position;
    if (here != null) _dot(canvas, _offset(map, here), scale, Tone.action, 10);
  }

  void _dot(Canvas canvas, Offset at, double scale, Color fill, double radius) {
    canvas.drawCircle(at, radius / scale, Paint()..color = fill);
    canvas.drawCircle(
      at,
      radius / scale,
      Paint()
        ..color = Tone.asphalt
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3 / scale,
    );
  }

  @override
  bool shouldRepaint(_CityPainter old) =>
      old.city != city ||
      old.order != order ||
      old.position != position ||
      old.bottom != bottom;
}
