import 'dart:convert';
import 'dart:typed_data';

import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';

const int photoMaxBytes = 512 * 1024;

class PickedPhoto {
  const PickedPhoto(this.bytes);

  final Uint8List bytes;
}

class PhotoTooLarge implements Exception {
  const PhotoTooLarge();
}

/// Camera/gallery capture, replaceable in tests.
abstract class PhotoSource {
  Future<PickedPhoto?> takePhoto();

  Future<PickedPhoto?> pickFromGallery();

  /// Android may discard the activity while the camera is open; the picker keeps
  /// the real captured file so it can be recovered on the next launch.
  Future<PickedPhoto?> retrieveLostPhoto();
}

class DevicePhotoSource implements PhotoSource {
  DevicePhotoSource({ImagePicker? picker}) : _picker = picker ?? ImagePicker();

  final ImagePicker _picker;

  Future<PickedPhoto?> _pick(ImageSource source) async {
    try {
      final file = await _picker.pickImage(
        source: source,
        maxWidth: 1440,
        imageQuality: 78,
      );
      if (file == null) return null;
      return PickedPhoto(await file.readAsBytes());
    } on Exception {
      return null;
    }
  }

  @override
  Future<PickedPhoto?> takePhoto() => _pick(ImageSource.camera);

  @override
  Future<PickedPhoto?> pickFromGallery() => _pick(ImageSource.gallery);

  @override
  Future<PickedPhoto?> retrieveLostPhoto() async {
    try {
      final response = await _picker.retrieveLostData();
      if (response.isEmpty) return null;
      final files = response.files;
      final file = files != null && files.isNotEmpty ? files.first : response.file;
      if (file == null) return null;
      return PickedPhoto(await file.readAsBytes());
    } on Exception {
      return null;
    }
  }
}

/// Downscales and re-encodes any accepted photo to JPEG within the server limit,
/// returning a complete data URL for POD/occurrence uploads.
String processPhoto(Uint8List bytes) {
  img.Image? decoded;
  try {
    decoded = img.decodeImage(bytes);
  } on Exception {
    decoded = null;
  }
  if (decoded == null) {
    throw const FormatException('invalid_image');
  }
  final oriented = img.bakeOrientation(decoded);
  const widths = [1280, 1024, 800, 640, 480];
  const qualities = [82, 70, 58, 46, 36];
  for (final width in widths) {
    img.Image sized = oriented.width > width
        ? img.copyResize(oriented, width: width, interpolation: img.Interpolation.average)
        : oriented;
    for (final quality in qualities) {
      final encoded = img.encodeJpg(sized, quality: quality);
      if (encoded.length <= photoMaxBytes) {
        return 'data:image/jpeg;base64,${base64Encode(encoded)}';
      }
      if (width == widths.last) {
        // Last resort: shrink one more step before giving up.
        sized = img.copyResize(sized, width: (sized.width * 0.7).round());
      }
    }
  }
  throw const PhotoTooLarge();
}
