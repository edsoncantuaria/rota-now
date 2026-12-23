import 'package:flutter/material.dart';

import '../core/geo.dart';
import '../core/i18n.dart';
import '../models/models.dart';
import '../state/courier_controller.dart';
import 'common.dart';

/// The only way the screens confirm a pickup: away from the store, or without a
/// reliable position, the driver has to say so explicitly. Null when they went back.
Future<ActionResult?> confirmPickupFlow(
  BuildContext context,
  CourierController controller,
  CourierOrder order,
) async {
  final check = await controller.checkPickup(order);
  if (!context.mounted) return null;
  if (check.needsConfirmation) {
    final t = AppStrings.of(context);
    final confirmed = await confirmDialog(
      context,
      title: t(check.locationUnavailable ? 'pickup.noGpsTitle' : 'pickup.offSiteTitle'),
      body: check.locationUnavailable
          ? t('pickup.noGpsBody')
          : t('pickup.offSiteBody', {'distance': formatDistance(check.distanceM!)}),
      cancelLabel: t('common.back'),
      confirmLabel: t('pickup.confirmAnyway'),
    );
    if (!confirmed) return null;
  }
  return controller.confirmPickup(order, check: check);
}
