package br.com.edsondev.rotanow_courier

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var floating: FloatingRoute? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val surface = FloatingRoute(applicationContext).also { floating = it }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "rotanow/device")
            .setMethodCallHandler { call, result ->
                val content = FloatingRoute.Content(
                    call.argument<String>("title").orEmpty(),
                    call.argument<String>("detail").orEmpty(),
                    call.argument<String>("status").orEmpty(),
                )
                when (call.method) {
                    "deviceName" -> result.success("${Build.MANUFACTURER} ${Build.MODEL}".take(80))
                    "locationProvider" -> result.success(if (hasPlayServices()) "fused" else "gps")
                    "canDrawOverlays" -> result.success(Settings.canDrawOverlays(this))
                    "openOverlaySettings" -> {
                        startActivity(
                            Intent(
                                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:$packageName"),
                            ),
                        )
                        result.success(null)
                    }
                    "requestNotifications" -> {
                        requestNotifications()
                        result.success(null)
                    }
                    "showBubble" -> {
                        surface.showBubble(content)
                        result.success(null)
                    }
                    "showNotice" -> {
                        surface.showNotice(content)
                        result.success(null)
                    }
                    "hideFloating" -> {
                        surface.hide()
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun hasPlayServices(): Boolean = try {
        packageManager.getPackageInfo("com.google.android.gms", 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }

    private fun requestNotifications() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val permission = Manifest.permission.POST_NOTIFICATIONS
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(permission), 41)
        }
    }

    override fun onDestroy() {
        floating?.hide()
        super.onDestroy()
    }
}
