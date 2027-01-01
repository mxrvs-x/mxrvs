package com.mxrvs.steptracker

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.os.UserManager
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

internal object StepTrackerStore {
  val lightStepActivityEvidence = LightStepActivityEvidence()
  @Volatile
  var ownerRevision = 0
    private set

  private const val PREFS = "mxrvs_native_step_tracker"
  private const val KEY_ENABLED = "tracking_enabled"
  private const val KEY_DATE = "activity_date"
  private const val KEY_STEPS = "daily_steps"
  private const val KEY_SENSOR_TOTAL = "last_sensor_total"
  private const val KEY_SENSOR_TIME = "last_sensor_time"
  private const val KEY_WEIGHT_KG = "weight_kg"
  private const val KEY_HEIGHT_CM = "height_cm"
  private const val KEY_LAST_WIDGET_STEPS = "last_widget_steps"
  private const val KEY_LAST_WIDGET_UPDATE = "last_widget_update"
  private const val KEY_IN_VEHICLE = "in_vehicle"
  private const val KEY_VEHICLE_UPDATED_AT = "vehicle_updated_at"
  private const val KEY_VEHICLE_CONFIRMED = "vehicle_confirmed"
  private const val KEY_VEHICLE_EXIT_AT = "vehicle_exit_at"
  private const val KEY_ACTIVITY_SAMPLE_AT = "activity_sample_at"
  private const val KEY_WALKING_SAMPLE_AT = "walking_sample_at"
  private const val KEY_ARCHIVED_ACTIVITIES = "archived_activities"
  private const val KEY_OWNER = "activity_owner"
  private const val KEY_OWNER_CHANGED_AT = "activity_owner_changed_at"

  private const val VEHICLE_STATE_MAX_AGE_MS = 5 * 60 * 1000L
  private const val VEHICLE_TRANSITION_MAX_AGE_MS = 15 * 60 * 1000L
  private const val WALKING_SAMPLE_WINDOW_MS = 60_000L

  private const val DEFAULT_STRIDE_METERS = 0.762
  private const val STRIDE_HEIGHT_RATIO = 0.415
  private const val STEPS_PER_MOVING_MINUTE = 100.0
  private const val WALKING_KCAL_PER_KG_KM = 0.5

  private fun prefs(context: Context) =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      val deviceContext = context.createDeviceProtectedStorageContext()
      val userManager = context.getSystemService(UserManager::class.java)

      if (!context.isDeviceProtectedStorage && userManager?.isUserUnlocked == true) {
        deviceContext.moveSharedPreferencesFrom(context, PREFS)
      }

      deviceContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    } else {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    }

  fun todayKey(date: Date = Date()): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.US).format(date)

  fun isEnabled(context: Context): Boolean =
    prefs(context).getBoolean(KEY_ENABLED, false)

  fun setEnabled(context: Context, enabled: Boolean) {
    prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply()
  }

  @Synchronized
  fun setOwner(context: Context, owner: String?) {
    val storage = prefs(context)
    val previousOwner = storage.getString(KEY_OWNER, null)
    if (previousOwner == owner) return

    val storedDate = storage.getString(KEY_DATE, null)
    val today = todayKey()
    val editor = storage.edit()
    if (previousOwner != null && storedDate != null) {
      archiveStoredActivity(storage, storedDate)
      editor.putString("checkpoint_date:$previousOwner", storedDate)
        .putInt("checkpoint_steps:$previousOwner", storage.getInt(KEY_STEPS, 0))
    }
    val steps = if (owner != null && storage.getString("checkpoint_date:$owner", null) == today)
      storage.getInt("checkpoint_steps:$owner", 0) else 0
    editor.putString(KEY_OWNER, owner)
      .putLong(KEY_OWNER_CHANGED_AT, System.currentTimeMillis())
      .putString(KEY_DATE, today)
      .putInt(KEY_STEPS, steps)
      .remove(KEY_SENSOR_TOTAL)
      .remove(KEY_SENSOR_TIME)
      .remove(KEY_WEIGHT_KG)
      .remove(KEY_HEIGHT_CM)
      .commit()
    lightStepActivityEvidence.reset()
    ownerRevision++
  }

  @Synchronized
  fun recordSensorTotal(
    context: Context,
    sensorTotal: Int,
    eventTimeMs: Long = System.currentTimeMillis(),
    countSteps: Boolean = true
  ): Int {
    val storage = prefs(context)
    val previousSensorTime = storage.getLong(KEY_SENSOR_TIME, 0L)
    if (eventTimeMs < storage.getLong(KEY_OWNER_CHANGED_AT, 0L)) return 0
    if (eventTimeMs < previousSensorTime && previousSensorTime <= System.currentTimeMillis()) {
      return 0
    }
    val today = todayKey()
    val eventDate = todayKey(Date(eventTimeMs))
    val storedDate = storage.getString(KEY_DATE, null)
    if (storedDate != null && storedDate != today) {
      archiveStoredActivity(storage, storedDate)
    }
    val previousSensorTotal = storage.getInt(KEY_SENSOR_TOTAL, -1)
    val previousSteps =
      if (storedDate == today) storage.getInt(KEY_STEPS, 0) else 0

    val suppressedThrough = vehicleSuppressedThrough(storage)
    // A cumulative sample that straddles the end of a ride can still include
    // vehicle motion. Use that sample as the new baseline.
    val delta =
      if (previousSensorTotal >= 0 && sensorTotal >= previousSensorTotal &&
        eventDate == today && countSteps && eventTimeMs > suppressedThrough &&
        previousSensorTime >= suppressedThrough
      ) sensorTotal - previousSensorTotal else 0
    val nextSteps = max(0, previousSteps + delta)

    storage.edit()
      .putString(KEY_DATE, today)
      .putInt(KEY_STEPS, nextSteps)
      .putInt(KEY_SENSOR_TOTAL, sensorTotal)
      .putLong(KEY_SENSOR_TIME, eventTimeMs)
      .apply()

    return delta
  }

  @Synchronized
  fun recordDetectedSteps(
    context: Context,
    detectedSteps: Int,
    eventTimeMs: Long = System.currentTimeMillis(),
    countSteps: Boolean = true
  ): Int {
    val storage = prefs(context)
    if (eventTimeMs < storage.getLong(KEY_OWNER_CHANGED_AT, 0L)) return 0
    val today = todayKey()
    val eventDate = todayKey(Date(eventTimeMs))
    val storedDate = storage.getString(KEY_DATE, null)

    if (storedDate != null && storedDate != today) {
      archiveStoredActivity(storage, storedDate)
    }

    val previousSteps =
      if (storedDate == today) storage.getInt(KEY_STEPS, 0) else 0
    val acceptedSteps =
      if (eventDate == today && countSteps && eventTimeMs > vehicleSuppressedThrough(storage))
        detectedSteps.coerceAtLeast(0) else 0
    val nextSteps = max(0, previousSteps + acceptedSteps)

    storage.edit()
      .putString(KEY_DATE, today)
      .putInt(KEY_STEPS, nextSteps)
      .apply()

    return acceptedSteps
  }

  fun setBodyMetrics(context: Context, weightKg: Double?, heightCm: Double?) {
    val editor = prefs(context).edit()

    if (weightKg != null && weightKg > 0) {
      editor.putFloat(KEY_WEIGHT_KG, weightKg.toFloat())
    } else {
      editor.remove(KEY_WEIGHT_KG)
    }
    if (heightCm != null && heightCm > 0) {
      editor.putFloat(KEY_HEIGHT_CM, heightCm.toFloat())
    } else {
      editor.remove(KEY_HEIGHT_CM)
    }

    editor.apply()
  }

  private fun vehicleSuppressedThrough(storage: SharedPreferences): Long {
    val exitedAt = storage.getLong(KEY_VEHICLE_EXIT_AT, 0L)
    if (!storage.getBoolean(KEY_IN_VEHICLE, false)) return exitedAt
    val updatedAt = storage.getLong(KEY_VEHICLE_UPDATED_AT, 0L)
    val ageLimit = if (storage.getBoolean(KEY_VEHICLE_CONFIRMED, false))
      VEHICLE_TRANSITION_MAX_AGE_MS else VEHICLE_STATE_MAX_AGE_MS
    return max(exitedAt, updatedAt + ageLimit)
  }

  fun isInVehicle(context: Context, nowMs: Long = System.currentTimeMillis()): Boolean {
    val storage = prefs(context)
    return storage.getBoolean(KEY_IN_VEHICLE, false) && nowMs <= vehicleSuppressedThrough(storage)
  }

  @Synchronized
  fun setInVehicle(context: Context, inVehicle: Boolean, updatedAt: Long, confirmed: Boolean = false) {
    val storage = prefs(context)
    if (updatedAt < storage.getLong(KEY_VEHICLE_UPDATED_AT, 0L)) return
    val wasInVehicle = storage.getBoolean(KEY_IN_VEHICLE, false)
    val alreadyConfirmed = storage.getBoolean(KEY_VEHICLE_CONFIRMED, false)
    val editor = storage.edit()
      .putBoolean(KEY_IN_VEHICLE, inVehicle)
      .putLong(KEY_VEHICLE_UPDATED_AT, updatedAt)
      .putBoolean(KEY_VEHICLE_CONFIRMED, inVehicle && (confirmed || alreadyConfirmed))
      .remove(KEY_WALKING_SAMPLE_AT)
    if (wasInVehicle && !inVehicle) editor.putLong(KEY_VEHICLE_EXIT_AT, updatedAt)
    editor.apply()
  }

  @Synchronized
  fun recordActivitySample(context: Context, vehicle: Boolean, walking: Boolean, sampledAt: Long) {
    val storage = prefs(context)
    if (sampledAt <= storage.getLong(KEY_ACTIVITY_SAMPLE_AT, 0L) ||
      sampledAt <= storage.getLong(KEY_VEHICLE_UPDATED_AT, 0L)) return

    storage.edit().putLong(KEY_ACTIVITY_SAMPLE_AT, sampledAt).apply()
    lightStepActivityEvidence.record(sampledAt, walking && !vehicle)
    if (vehicle) {
      setInVehicle(context, true, sampledAt)
    } else if (walking && isInVehicle(context, sampledAt)) {
      val previousWalking = storage.getLong(KEY_WALKING_SAMPLE_AT, 0L)
      if (previousWalking > 0 && sampledAt - previousWalking <= WALKING_SAMPLE_WINDOW_MS) {
        setInVehicle(context, false, sampledAt)
      } else {
        storage.edit().putLong(KEY_WALKING_SAMPLE_AT, sampledAt).apply()
      }
    } else {
      storage.edit().remove(KEY_WALKING_SAMPLE_AT).apply()
    }
  }

  @Synchronized
  fun getSteps(context: Context): Int {
    val storage = prefs(context)
    val storedDate = storage.getString(KEY_DATE, null)
    if (storedDate != null && storedDate != todayKey()) {
      archiveStoredActivity(storage, storedDate)
      storage.edit()
        .putString(KEY_DATE, todayKey())
        .putInt(KEY_STEPS, 0)
        .apply()
      return 0
    }

    return if (storedDate == todayKey()) {
      max(0, storage.getInt(KEY_STEPS, 0))
    } else {
      0
    }
  }

  @Synchronized
  fun archiveCurrentActivity(context: Context, owner: String) {
    val storage = prefs(context)
    if (storage.getString(KEY_OWNER, null) != owner) return
    val storedDate = storage.getString(KEY_DATE, null) ?: return
    archiveStoredActivity(storage, storedDate)
  }

  @Synchronized
  fun getArchivedActivities(context: Context, owner: String): List<Map<String, Any>> {
    val stored = prefs(context).getString(KEY_ARCHIVED_ACTIVITIES, "[]") ?: "[]"
    val array = runCatching { JSONArray(stored) }.getOrElse { JSONArray() }

    return (0 until array.length()).mapNotNull { index ->
      val item = array.optJSONObject(index) ?: return@mapNotNull null
      val date = item.optString("activityDate")
      if (item.optString("owner") != owner || date.isBlank()) return@mapNotNull null

      mapOf(
        "activityDate" to date,
        "steps" to item.optInt("steps", 0),
        "durationSeconds" to item.optInt("durationSeconds", 0),
        "caloriesBurned" to item.optDouble("caloriesBurned", 0.0)
      )
    }
  }

  @Synchronized
  fun removeArchivedActivity(context: Context, owner: String, activityDate: String, syncedSteps: Int) {
    val storage = prefs(context)
    val stored = storage.getString(KEY_ARCHIVED_ACTIVITIES, "[]") ?: "[]"
    val source = runCatching { JSONArray(stored) }.getOrElse { JSONArray() }
    val next = JSONArray()

    for (index in 0 until source.length()) {
      val item = source.optJSONObject(index) ?: continue
      if (
        item.optString("owner") != owner ||
        item.optString("activityDate") != activityDate ||
        item.optInt("steps", 0) > syncedSteps
      ) {
        next.put(item)
      }
    }

    storage.edit().putString(KEY_ARCHIVED_ACTIVITIES, next.toString()).apply()
  }

  private fun archiveStoredActivity(storage: SharedPreferences, activityDate: String) {
    val owner = storage.getString(KEY_OWNER, null) ?: return
    val steps = max(0, storage.getInt(KEY_STEPS, 0))
    val heightCm = storage.getFloat(KEY_HEIGHT_CM, 0f).toDouble().takeIf { it > 0 }
    val weightKg = storage.getFloat(KEY_WEIGHT_KG, 0f).toDouble().takeIf { it > 0 }
    val strideMeters =
      if (heightCm != null) (heightCm / 100.0) * STRIDE_HEIGHT_RATIO
      else DEFAULT_STRIDE_METERS
    val distanceKm = steps * strideMeters / 1000.0
    val durationSeconds = (steps / STEPS_PER_MOVING_MINUTE * 60.0).roundToInt()
    val calories =
      if (weightKg != null) weightKg * distanceKm * WALKING_KCAL_PER_KG_KM
      else 0.0
    val storedQueue = storage.getString(KEY_ARCHIVED_ACTIVITIES, "[]") ?: "[]"
    val source = runCatching { JSONArray(storedQueue) }.getOrElse { JSONArray() }
    val next = JSONArray()

    // Re-archiving the same day replaces its earlier checkpoint with the
    // final counter value observed at rollover.
    for (index in 0 until source.length()) {
      val item = source.optJSONObject(index) ?: continue
      if (item.optString("owner") != owner || item.optString("activityDate") != activityDate) next.put(item)
    }

    next.put(
      JSONObject()
        .put("owner", owner)
        .put("activityDate", activityDate)
        .put("steps", steps)
        .put("durationSeconds", durationSeconds)
        .put("caloriesBurned", calories)
    )
    storage.edit().putString(KEY_ARCHIVED_ACTIVITIES, next.toString()).apply()
  }

  @Synchronized
  fun snapshot(context: Context): Map<String, Any?> {
    val storage = prefs(context)
    val steps = getSteps(context)
    val weightKg = storage.getFloat(KEY_WEIGHT_KG, 0f).toDouble()
      .takeIf { it > 0 }
    val heightCm = storage.getFloat(KEY_HEIGHT_CM, 0f).toDouble()
      .takeIf { it > 0 }
    val strideMeters =
      if (heightCm != null) (heightCm / 100.0) * STRIDE_HEIGHT_RATIO
      else DEFAULT_STRIDE_METERS
    val distanceKm = steps * strideMeters / 1000.0
    val movingSeconds = (steps / STEPS_PER_MOVING_MINUTE * 60.0).roundToInt()
    val calories =
      if (weightKg != null) (weightKg * distanceKm * WALKING_KCAL_PER_KG_KM).roundToInt()
      else 0

    return mapOf(
      "date" to todayKey(),
      "steps" to steps,
      "movingSeconds" to movingSeconds,
      "distanceKm" to distanceKm,
      "caloriesBurned" to calories,
      "weightKg" to weightKg,
      "heightCm" to heightCm,
      "trackingEnabled" to isEnabled(context),
      "inVehicle" to isInVehicle(context),
      "vehicleActivityUpdatedAt" to storage.getLong(KEY_VEHICLE_UPDATED_AT, 0L)
    )
  }

  fun shouldRefreshWidget(context: Context, steps: Int, nowMs: Long): Boolean {
    val storage = prefs(context)
    val lastSteps = storage.getInt(KEY_LAST_WIDGET_STEPS, -1)
    val lastUpdate = storage.getLong(KEY_LAST_WIDGET_UPDATE, 0L)
    return lastSteps < 0 || steps - lastSteps >= 5 || nowMs - lastUpdate >= 30_000L
  }

  fun markWidgetRefreshed(context: Context, steps: Int, nowMs: Long) {
    prefs(context).edit()
      .putInt(KEY_LAST_WIDGET_STEPS, steps)
      .putLong(KEY_LAST_WIDGET_UPDATE, nowMs)
      .apply()
  }
}
