package ir.schoolium.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.webkit.MimeTypeMap
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.adtrace.sdk.AdTrace
import io.adtrace.sdk.AdTraceEvent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        private const val CHANNEL = "ir.schoolium.app/native"
        private const val REQ_MEDIA_PERMISSIONS = 4101
        private const val REQ_FILE_PICKER = 4102
    }

    private var pendingPermissionResult: MethodChannel.Result? = null
    private var pendingFilePickerResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "requestMediaPermissions" -> {
                        val needCamera = call.argument<Boolean>("camera") ?: false
                        val needMic = call.argument<Boolean>("microphone") ?: false
                        handleMediaPermissions(needCamera, needMic, result)
                    }
                    "pickFiles" -> {
                        val acceptTypes = call.argument<List<String>>("acceptTypes") ?: emptyList()
                        val allowMultiple = call.argument<Boolean>("allowMultiple") ?: false
                        handleFilePicker(acceptTypes, allowMultiple, result)
                    }
                    "trackAdtraceEvent" -> {
                        val eventToken = call.argument<String>("eventToken")?.trim().orEmpty()
                        if (eventToken.isNotEmpty()) {
                            AdTrace.trackEvent(AdTraceEvent(eventToken))
                        }
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun handleMediaPermissions(
        needCamera: Boolean,
        needMic: Boolean,
        result: MethodChannel.Result,
    ) {
        val missing = mutableListOf<String>()
        if (needCamera &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.CAMERA)
        }
        if (needMic &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.RECORD_AUDIO)
        }

        if (missing.isEmpty()) {
            result.success(true)
            return
        }

        pendingPermissionResult?.success(false)
        pendingPermissionResult = result
        ActivityCompat.requestPermissions(this, missing.toTypedArray(), REQ_MEDIA_PERMISSIONS)
    }

    private fun handleFilePicker(
        acceptTypes: List<String>,
        allowMultiple: Boolean,
        result: MethodChannel.Result,
    ) {
        pendingFilePickerResult?.success(emptyList<String>())
        pendingFilePickerResult = result

        val resolvedMimes = acceptTypes
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .mapNotNull { entry ->
                when {
                    entry.contains("/") -> entry
                    entry.startsWith(".") ->
                        MimeTypeMap.getSingleton().getMimeTypeFromExtension(entry.removePrefix("."))
                    else -> null
                }
            }
            .distinct()

        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (resolvedMimes.size == 1) resolvedMimes.first() else "*/*"
            if (resolvedMimes.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, resolvedMimes.toTypedArray())
            }
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
        }

        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent.createChooser(intent, null), REQ_FILE_PICKER)
        } catch (_: Exception) {
            pendingFilePickerResult?.success(emptyList<String>())
            pendingFilePickerResult = null
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        if (requestCode == REQ_MEDIA_PERMISSIONS) {
            val granted =
                grantResults.isNotEmpty() &&
                    grantResults.all { it == PackageManager.PERMISSION_GRANTED }
            pendingPermissionResult?.success(granted)
            pendingPermissionResult = null
            return
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    @Deprecated("Required for FlutterActivity file chooser integration")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_FILE_PICKER) {
            val uris = mutableListOf<String>()
            if (resultCode == Activity.RESULT_OK && data != null) {
                val clipData = data.clipData
                if (clipData != null) {
                    for (i in 0 until clipData.itemCount) {
                        clipData.getItemAt(i)?.uri?.toString()?.let { uris.add(it) }
                    }
                } else {
                    data.data?.toString()?.let { uris.add(it) }
                }
            }
            pendingFilePickerResult?.success(uris)
            pendingFilePickerResult = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }
}
