import 'package:flutter/material.dart';

/// Vehicles offered to a company fleet. `bike` only exists in older records: read, never offered.
const fleetVehicles = ['truck', 'van', 'car', 'moto'];

IconData vehicleIcon(String vehicle) => switch (vehicle) {
  'truck' => Icons.local_shipping_outlined,
  'van' => Icons.airport_shuttle_outlined,
  'car' => Icons.directions_car_outlined,
  'bike' => Icons.pedal_bike_outlined,
  _ => Icons.two_wheeler_outlined,
};
