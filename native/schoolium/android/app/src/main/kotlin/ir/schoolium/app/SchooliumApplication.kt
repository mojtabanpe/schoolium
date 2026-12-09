package ir.schoolium.app

import android.app.Application
import io.adtrace.sdk.AdTrace
import io.adtrace.sdk.AdTraceConfig

/**
 * Application entry point that initializes the AdTrace Android SDK once per
 * process start. Session tracking in AdTrace 3.0.1 is automatic via the SDK's
 * SystemLifecycleContentProvider.
 */
class SchooliumApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        val environment = if (BuildConfig.DEBUG) {
            AdTraceConfig.ENVIRONMENT_SANDBOX
        } else {
            AdTraceConfig.ENVIRONMENT_PRODUCTION
        }
        val config = AdTraceConfig(this, ADTRACE_APP_TOKEN, environment)
        AdTrace.onCreate(config)
    }

    companion object {
        private const val ADTRACE_APP_TOKEN = "n7wkiisknd53"
    }
}
