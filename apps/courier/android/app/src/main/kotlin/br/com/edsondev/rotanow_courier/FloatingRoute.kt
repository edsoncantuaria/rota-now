package br.com.edsondev.rotanow_courier

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.provider.Settings
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs

/** The active route outside the app: a draggable window, or a persistent notification. */
class FloatingRoute(private val context: Context) {
    data class Content(val title: String, val detail: String, val status: String)

    private val windows = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val notifications =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    private var bubble: LinearLayout? = null

    fun showBubble(content: Content) {
        if (!Settings.canDrawOverlays(context)) {
            showNotice(content)
            return
        }
        notifications.cancel(NOTICE_ID)
        val view = bubble ?: createBubble()
        val texts = listOf(content.title, content.detail, content.status)
        texts.forEachIndexed { index, text ->
            val line = view.getChildAt(index) as TextView
            line.text = text
            line.visibility = if (text.isEmpty()) View.GONE else View.VISIBLE
        }
        view.contentDescription = texts.filter { it.isNotEmpty() }.joinToString(", ")
    }

    fun showNotice(content: Content) {
        removeBubble()
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            notifications.createNotificationChannel(
                NotificationChannel(CHANNEL, "RotaNow", NotificationManager.IMPORTANCE_LOW),
            )
            Notification.Builder(context, CHANNEL)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }
        val open = PendingIntent.getActivity(context, 0, openApp(), PendingIntent.FLAG_IMMUTABLE)
        notifications.notify(
            NOTICE_ID,
            builder
                .setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(content.title)
                .setContentText(
                    listOf(content.detail, content.status).filter { it.isNotEmpty() }
                        .joinToString(" · "),
                )
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build(),
        )
    }

    fun hide() {
        removeBubble()
        notifications.cancel(NOTICE_ID)
    }

    private fun removeBubble() {
        bubble?.let { windows.removeView(it) }
        bubble = null
    }

    private fun openApp(): Intent =
        Intent(context, MainActivity::class.java).addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT,
        )

    private fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).toInt()

    private fun line(size: Float, color: String, bold: Boolean) = TextView(context).apply {
        textSize = size
        setTextColor(Color.parseColor(color))
        if (bold) typeface = Typeface.DEFAULT_BOLD
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        maxWidth = dp(220)
    }

    private fun createBubble(): LinearLayout {
        // Colours of the dark theme: readable over navigation apps by day and by night.
        val view = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(8), dp(12), dp(8))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#F2121821"))
                cornerRadius = dp(8).toFloat()
                setStroke(dp(2), Color.parseColor("#10B981"))
            }
            addView(line(14f, "#EEF2F6", true))
            addView(line(13f, "#10B981", true))
            addView(line(11f, "#A3B0BF", false))
        }
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = dp(12)
            y = dp(96)
        }
        view.setOnTouchListener(DragOrTap(params))
        windows.addView(view, params)
        bubble = view
        return view
    }

    /** Dragging moves the window; a tap brings the app back where it was. */
    private inner class DragOrTap(private val params: WindowManager.LayoutParams) :
        View.OnTouchListener {
        private val slop = ViewConfiguration.get(context).scaledTouchSlop
        private var downX = 0f
        private var downY = 0f
        private var startX = 0
        private var startY = 0
        private var dragging = false

        override fun onTouch(view: View, event: MotionEvent): Boolean {
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    startX = params.x
                    startY = params.y
                    dragging = false
                }
                MotionEvent.ACTION_MOVE -> {
                    val moveX = event.rawX - downX
                    val moveY = event.rawY - downY
                    dragging = dragging || abs(moveX) > slop || abs(moveY) > slop
                    if (dragging) {
                        params.x = startX + moveX.toInt()
                        params.y = startY + moveY.toInt()
                        windows.updateViewLayout(view, params)
                    }
                }
                MotionEvent.ACTION_UP -> if (!dragging) context.startActivity(openApp())
            }
            return true
        }
    }

    private companion object {
        const val CHANNEL = "rotanow_route"
        const val NOTICE_ID = 7102
    }
}
