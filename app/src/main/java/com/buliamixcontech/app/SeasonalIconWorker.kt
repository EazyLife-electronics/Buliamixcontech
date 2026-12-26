package com.buliamixcontech.app

import android.content.ComponentName
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.chrono.HijrahDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoField
import java.util.concurrent.TimeUnit

/**
 * Keeps the launcher icon in step with the shop's festival schedule, with or without the app open.
 *
 * One place decides and one place switches:
 *  - SeasonalIconWorker reads the public theme settings, works out today's festival and switches the icon.
 *  - LauncherIcon is the only code that touches the icon entries.
 *  - The website, when it is open, tells the app which festival it is showing (SeasonalIconSync.onWebReport).
 *
 * Every run leaves a one-line result (IconStatus). The debug app shows it as a message, so a failure is
 * never silent: adb logcat -s BuliamixIcon shows the same lines.
 */
class SeasonalIconWorker(context: Context, params: WorkerParameters) :
    CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val announce = inputData.getBoolean(KEY_ANNOUNCE, false)
        return try {
            var problem: String? = null
            val fresh: JSONObject? = try {
                downloadSettings().also { prefs.edit().putString(KEY_SETTINGS, it.toString()).apply() }
            } catch (e: Exception) {
                problem = e.message ?: e.javaClass.simpleName
                null
            }
            val saved = prefs.getString(KEY_SETTINGS, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
            val settings = fresh ?: saved
            val webEvent = prefs.getString(KEY_WEB_EVENT, "").orEmpty()

            val eventId: String?
            val source: String
            when {
                settings != null -> {
                    eventId = ThemeCalendar.resolve(settings)
                    source = if (fresh != null) "server" else "saved settings"
                }
                webEvent.isNotEmpty() -> {
                    eventId = webEvent
                    source = "the website"
                }
                else -> {
                    IconStatus.save(ctx, "No theme data yet: $problem", announce)
                    return if (runAttemptCount < 5) Result.retry() else Result.failure()
                }
            }
            val alias = ThemeCalendar.aliasFor(eventId)
            val switched = LauncherIcon.apply(ctx, alias)
            val label = if (eventId == null) "no festival today" else eventId
            val note = if (problem != null && fresh == null) " Server not reachable: $problem" else ""
            IconStatus.save(ctx, (if (switched) "Icon $alias ($label, from $source)." else "Could not switch to $alias.") + note, announce)
            SeasonalIconSync.scheduleNextMidnight(ctx)
            Result.success()
        } catch (e: Exception) {
            IconStatus.save(ctx, "Icon sync error: ${e.message ?: e.javaClass.simpleName}", announce)
            Result.retry()
        }
    }

    private fun downloadSettings(): JSONObject {
        val url = URL(
            "https://firestore.googleapis.com/v1/projects/smart-homes-buliamix/databases/(default)/documents/siteSettings/theme" +
                "?key=AIzaSyDg3BtX-5K7MH4yv10oDbsmZIZZUXxKab4"
        )
        val connection = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10000
            readTimeout = 10000
            setRequestProperty("Accept", "application/json")
        }
        try {
            val code = connection.responseCode
            // No settings document yet means the admin has never saved the theme page: the website then uses its defaults.
            if (code == 404) return JSONObject()
            if (code !in 200..299) {
                val detail = runCatching { connection.errorStream?.bufferedReader()?.use { it.readText() } }
                    .getOrNull().orEmpty().replace(Regex("\\s+"), " ").take(160)
                throw IllegalStateException("server answered $code $detail".trim())
            }
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            val fields = JSONObject(body).optJSONObject("fields")
                ?: throw IllegalStateException("theme settings document has no fields")
            return FirestoreFields.decode(fields)
        } finally {
            connection.disconnect()
        }
    }

    companion object {
        const val PREFS = "buliamix_seasonal_launcher"
        const val KEY_SETTINGS = "last_valid_theme_settings"
        const val KEY_WEB_EVENT = "web_event"
        const val KEY_ANNOUNCE = "announce"
    }
}

object SeasonalIconSync {
    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Called every time the app opens: keeps the 15-minute background check going and checks right now. */
    fun schedule(context: Context) {
        val manager = WorkManager.getInstance(context)
        val periodic = PeriodicWorkRequestBuilder<SeasonalIconWorker>(15, TimeUnit.MINUTES)
            .setConstraints(network)
            .build()
        manager.enqueueUniquePeriodicWork("buliamix_seasonal_icon_sync", ExistingPeriodicWorkPolicy.UPDATE, periodic)
        runNow(context, announce = true)
        scheduleNextMidnight(context)
    }

    fun runNow(context: Context, announce: Boolean) {
        val now = OneTimeWorkRequestBuilder<SeasonalIconWorker>()
            .setConstraints(network)
            .setInputData(workDataOf(SeasonalIconWorker.KEY_ANNOUNCE to announce))
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("buliamix_seasonal_icon_sync_now", ExistingWorkPolicy.REPLACE, now)
    }

    /** One extra check just after midnight in Lagos, so a festival that starts today shows today. */
    fun scheduleNextMidnight(context: Context) {
        val zone = ZoneId.of("Africa/Lagos")
        val now = ZonedDateTime.now(zone)
        val next = now.toLocalDate().plusDays(1).atTime(0, 2).atZone(zone)
        val minutes = Duration.between(now, next).toMinutes().coerceAtLeast(1)
        val request = OneTimeWorkRequestBuilder<SeasonalIconWorker>()
            .setConstraints(network)
            .setInitialDelay(minutes, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("buliamix_seasonal_icon_midnight", ExistingWorkPolicy.KEEP, request)
    }

    /** The website is open and says which festival it is showing. */
    fun onWebReport(context: Context, eventId: String) {
        val prefs = context.getSharedPreferences(SeasonalIconWorker.PREFS, Context.MODE_PRIVATE)
        if (eventId.isNotEmpty()) {
            prefs.edit().putString(SeasonalIconWorker.KEY_WEB_EVENT, eventId).apply()
            val alias = ThemeCalendar.aliasFor(eventId)
            val ok = LauncherIcon.apply(context, alias)
            IconStatus.save(context, if (ok) "Icon $alias (from the open website)." else "Could not switch to $alias.", false)
        } else {
            prefs.edit().remove(SeasonalIconWorker.KEY_WEB_EVENT).apply()
        }
        runNow(context, announce = false)       // also refreshes the saved server settings
    }

    /** Debug app only: shows the result of the last check when the app opens. */
    fun announceLast(context: Context) = IconStatus.toast(context, IconStatus.describe(context))
}

/** The only code that switches the icon. */
internal object LauncherIcon {
    const val DEFAULT = "Icon_default"
    val ALL: List<String> = listOf(
        DEFAULT, "Icon_blackfriday", "Icon_children", "Icon_christmas",
        "Icon_democracy", "Icon_easter", "Icon_eid_adha", "Icon_eid_fitr",
        "Icon_fathers_day", "Icon_flash_sale", "Icon_football_ng", "Icon_halloween",
        "Icon_independence", "Icon_islamic_new_year", "Icon_mawlid",
        "Icon_mothers_day", "Icon_newyear", "Icon_ramadan", "Icon_valentine",
        "Icon_womens_day", "Icon_workers"
    )

    // The icon entries (activity-alias in the manifest) always live in the code package com.buliamixcontech.app,
    // while the installed app id can differ from it (the debug app is com.buliamixcontech.app.debug).
    private fun component(context: Context, name: String) =
        ComponentName(context.packageName, MainActivity::class.java.name.substringBeforeLast('.') + "." + name)

    private fun isEnabled(context: Context, name: String): Boolean =
        when (context.packageManager.getComponentEnabledSetting(component(context, name))) {
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
            PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> name == DEFAULT      // the manifest enables only the default entry
            else -> false
        }

    fun current(context: Context): String? = ALL.firstOrNull { isEnabled(context, it) }

    /** Switches to [alias]. The new icon is turned on before the old one is turned off, so the app always has a launcher entry. */
    fun apply(context: Context, alias: String): Boolean {
        if (alias !in ALL) return false
        return try {
            val pm = context.packageManager
            if (!isEnabled(context, alias)) {
                pm.setComponentEnabledSetting(component(context, alias), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
            }
            ALL.forEach { name ->
                if (name != alias && isEnabled(context, name)) {
                    pm.setComponentEnabledSetting(component(context, name), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
                }
            }
            current(context) == alias            // read it back: true only if the switch really took
        } catch (e: Exception) {
            Log.w("BuliamixIcon", "Could not switch the launcher icon to $alias", e)
            false
        }
    }
}

/** Last result of the icon sync, kept so a failure can be seen instead of guessed. */
internal object IconStatus {
    private const val KEY_TEXT = "status_text"
    private const val KEY_TIME = "status_time"
    private val clock = DateTimeFormatter.ofPattern("d MMM, HH:mm")

    private fun isDebugApp(context: Context) = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    fun save(context: Context, text: String, announce: Boolean) {
        Log.i("BuliamixIcon", text)
        context.getSharedPreferences(SeasonalIconWorker.PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_TEXT, text).putLong(KEY_TIME, System.currentTimeMillis()).apply()
        if (announce) toast(context, describe(context))
    }

    fun describe(context: Context): String {
        val prefs = context.getSharedPreferences(SeasonalIconWorker.PREFS, Context.MODE_PRIVATE)
        val text = prefs.getString(KEY_TEXT, null) ?: return "Icon sync has not run yet."
        val time = prefs.getLong(KEY_TIME, 0L)
        val at = if (time > 0) clock.format(Instant.ofEpochMilli(time).atZone(ZoneId.of("Africa/Lagos"))) else "?"
        return "$text [$at]"
    }

    fun toast(context: Context, text: String) {
        if (!isDebugApp(context)) return
        Handler(Looper.getMainLooper()).post { Toast.makeText(context.applicationContext, text, Toast.LENGTH_LONG).show() }
    }
}

internal object FirestoreFields {
    fun decode(fields: JSONObject): JSONObject {
        val out = JSONObject()
        out.put("mode", string(fields, "mode", "auto"))
        out.put("manualId", string(fields, "manualId", ""))
        out.put("manualUntil", string(fields, "manualUntil", ""))
        out.put("hijriOffset", number(fields, "hijriOffset", 0))
        out.put("enabled", map(fields.optJSONObject("enabled")) { it.optBoolean("booleanValue", true) })
        out.put("ranges", map(fields.optJSONObject("ranges")) { value ->
            val f = value.optJSONObject("mapValue")?.optJSONObject("fields") ?: JSONObject()
            JSONObject().put("from", string(f, "from", "")).put("to", string(f, "to", ""))
        })
        return out
    }

    private fun string(fields: JSONObject, key: String, fallback: String): String =
        fields.optJSONObject(key)?.optString("stringValue", fallback) ?: fallback

    private fun number(fields: JSONObject, key: String, fallback: Int): Int {
        val value = fields.optJSONObject(key) ?: return fallback
        return value.optString("integerValue", value.optString("doubleValue", fallback.toString())).toDoubleOrNull()?.toInt() ?: fallback
    }

    private fun map(source: JSONObject?, value: (JSONObject) -> Any): JSONObject {
        val entries = source?.optJSONObject("mapValue")?.optJSONObject("fields") ?: return JSONObject()
        val out = JSONObject()
        val keys = entries.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            out.put(key, value(entries.optJSONObject(key) ?: JSONObject()))
        }
        return out
    }
}

internal object ThemeCalendar {
    private data class Event(val id: String, val priority: Int, val defaultOn: Boolean = true)
    private val events = listOf(
        Event("christmas", 60), Event("newyear", 70), Event("easter", 70),
        Event("ramadan", 60), Event("eid-fitr", 85), Event("eid-adha", 85),
        Event("islamic-new-year", 55), Event("mawlid", 55), Event("independence", 75),
        Event("democracy", 70), Event("workers", 55), Event("children", 50),
        Event("valentine", 50), Event("womens-day", 45), Event("mothers-day", 50),
        Event("fathers-day", 45), Event("blackfriday", 65), Event("halloween", 40, false),
        // Admin-scheduled events have no fixed calendar date; they activate from custom ranges.
        Event("football-ng", 80), Event("football-world", 80), Event("matchday", 82), Event("flash-sale", 78),
        Event("custom-a", 78), Event("custom-b", 78)
    )

    fun aliasFor(id: String?): String = when (id) {
        "christmas" -> "Icon_christmas"
        "newyear" -> "Icon_newyear"
        "easter" -> "Icon_easter"
        "ramadan" -> "Icon_ramadan"
        "eid-fitr" -> "Icon_eid_fitr"
        "eid-adha" -> "Icon_eid_adha"
        "islamic-new-year" -> "Icon_islamic_new_year"
        "mawlid" -> "Icon_mawlid"
        "independence" -> "Icon_independence"
        "democracy" -> "Icon_democracy"
        "workers" -> "Icon_workers"
        "children" -> "Icon_children"
        "valentine" -> "Icon_valentine"
        "womens-day" -> "Icon_womens_day"
        "mothers-day" -> "Icon_mothers_day"
        "fathers-day" -> "Icon_fathers_day"
        "blackfriday" -> "Icon_blackfriday"
        "halloween" -> "Icon_halloween"
        "football-ng", "football-world", "matchday" -> "Icon_football_ng"
        "flash-sale" -> "Icon_flash_sale"
        else -> "Icon_default"
    }

    fun resolve(raw: JSONObject): String? {
        val mode = raw.optString("mode", "auto")
        if (mode == "off") return null
        val today = LocalDate.now(ZoneId.of("Africa/Lagos"))
        val manualId = raw.optString("manualId", "")
        if (mode == "manual" && manualId.isNotBlank()) {
            val until = runCatching { LocalDate.parse(raw.optString("manualUntil")) }.getOrNull()
            if (until == null || !today.isAfter(until)) return manualId
        }
        val enabled = raw.optJSONObject("enabled") ?: JSONObject()
        val ranges = raw.optJSONObject("ranges") ?: JSONObject()
        return events.filter { event ->
            val isOn = if (enabled.has(event.id)) enabled.optBoolean(event.id, event.defaultOn) else event.defaultOn
            if (!isOn) return@filter false
            val custom = ranges.optJSONObject(event.id)
            if (custom != null) {
                val from = runCatching { LocalDate.parse(custom.optString("from")) }.getOrNull()
                val to = runCatching { LocalDate.parse(custom.optString("to")) }.getOrNull()
                from != null && to != null && !today.isBefore(from) && !today.isAfter(to)
            } else matchesBuiltIn(event.id, today, raw.optInt("hijriOffset", 0))
        }.maxByOrNull { it.priority }?.id
    }

    private fun matchesBuiltIn(id: String, date: LocalDate, hijriOffset: Int): Boolean {
        val md = date.monthValue * 100 + date.dayOfMonth
        fun range(from: Int, to: Int): Boolean = if (from <= to) md in from..to else md >= from || md <= to
        when (id) {
            "christmas" -> return range(1201, 1226)
            "newyear" -> return range(1227, 1231) || range(101, 103)
            "independence" -> return range(928, 1002)
            "democracy" -> return range(611, 612)
            "workers" -> return range(430, 501)
            "children" -> return md == 527
            "valentine" -> return range(210, 214)
            "womens-day" -> return range(307, 308)
            "halloween" -> return range(1030, 1031)
            "easter" -> return date in easter(date.year).minusDays(2)..easter(date.year).plusDays(1)
            "mothers-day" -> return date in nthWeekday(date.year, 5, 7, 2).minusDays(3)..nthWeekday(date.year, 5, 7, 2)
            "fathers-day" -> return date in nthWeekday(date.year, 6, 7, 3).minusDays(3)..nthWeekday(date.year, 6, 7, 3)
            "blackfriday" -> return date in nthWeekday(date.year, 11, 5, 4).minusDays(7)..nthWeekday(date.year, 11, 5, 4).plusDays(3)
            "ramadan", "eid-fitr", "eid-adha", "islamic-new-year", "mawlid" -> return hijriMatch(date, id, hijriOffset)
        }
        return false
    }

    private fun hijriMatch(date: LocalDate, id: String, offset: Int): Boolean {
        if (Build.VERSION.SDK_INT < 26) return false
        return try {
            val h = HijrahDate.from(date.plusDays(offset.toLong()))
            val month = h.get(ChronoField.MONTH_OF_YEAR)
            val day = h.get(ChronoField.DAY_OF_MONTH)
            when (id) {
                "ramadan" -> month == 9 && day in 1..30
                "eid-fitr" -> month == 10 && day in 1..3
                "eid-adha" -> month == 12 && day in 8..13
                "islamic-new-year" -> month == 1 && day in 1..2
                "mawlid" -> month == 3 && day in 11..12
                else -> false
            }
        } catch (_: Exception) { false }
    }

    private fun nthWeekday(year: Int, month: Int, weekday: Int, n: Int): LocalDate {
        val first = LocalDate.of(year, month, 1)
        val shift = (weekday - first.dayOfWeek.value + 7) % 7
        return first.plusDays((shift + (n - 1) * 7).toLong())
    }

    private fun easter(year: Int): LocalDate {
        val a = year % 19; val b = year / 100; val c = year % 100
        val d = b / 4; val e = b % 4; val f = (b + 8) / 25
        val g = (b - f + 1) / 3; val h = (19 * a + b - d - g + 15) % 30
        val i = c / 4; val k = c % 4; val l = (32 + 2 * e + 2 * i - h - k) % 7
        val m = (a + 11 * h + 22 * l) / 451
        val month = (h + l - 7 * m + 114) / 31
        val day = (h + l - 7 * m + 114) % 31 + 1
        return LocalDate.of(year, month, day)
    }
}
