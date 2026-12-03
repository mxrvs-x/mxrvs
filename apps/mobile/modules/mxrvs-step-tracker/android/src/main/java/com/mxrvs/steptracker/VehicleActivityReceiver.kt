package com.mxrvs.steptracker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import com.google.android.gms.location.ActivityRecognitionResult
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity

class VehicleActivityReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!StepTrackerStore.isEnabled(context)) return

    if (ActivityTransitionResult.hasResult(intent)) {
      handleTransitionResult(context, intent)
      return
    }

    if (ActivityRecognitionResult.hasResult(intent)) {
      handleCurrentActivityResult(context, intent)
    }
  }

  private fun handleTransitionResult(context: Context, intent: Intent) {

    val result = ActivityTransitionResult.extractResult(intent) ?: return

    result.transitionEvents
      .filter { it.activityType == DetectedActivity.IN_VEHICLE }
      .forEach { event ->
        val elapsedSinceEventMs =
          ((SystemClock.elapsedRealtimeNanos() - event.elapsedRealTimeNanos) / 1_000_000L)
            .coerceAtLeast(0L)
        val eventWallTimeMs = System.currentTimeMillis() - elapsedSinceEventMs
        val inVehicle =
          event.transitionType == ActivityTransition.ACTIVITY_TRANSITION_ENTER

        StepTrackerStore.setInVehicle(context, inVehicle, eventWallTimeMs, confirmed = true)
      }
  }

  private fun handleCurrentActivityResult(context: Context, intent: Intent) {
    val result = ActivityRecognitionResult.extractResult(intent) ?: return
    val vehicleConfidence = result.getActivityConfidence(DetectedActivity.IN_VEHICLE)
    val pedestrianConfidence = maxOf(
      result.getActivityConfidence(DetectedActivity.ON_FOOT),
      result.getActivityConfidence(DetectedActivity.WALKING),
      result.getActivityConfidence(DetectedActivity.RUNNING)
    )
    StepTrackerStore.recordActivitySample(
      context,
      vehicle = vehicleConfidence >= MIN_VEHICLE_CONFIDENCE &&
        vehicleConfidence >= pedestrianConfidence,
      walking = pedestrianConfidence >= MIN_PEDESTRIAN_CONFIDENCE &&
        vehicleConfidence < MAX_VEHICLE_CONFIDENCE_WHILE_WALKING,
      sampledAt = result.time
    )
  }

  companion object {
    private const val MIN_VEHICLE_CONFIDENCE = 60
    private const val MIN_PEDESTRIAN_CONFIDENCE = 80
    private const val MAX_VEHICLE_CONFIDENCE_WHILE_WALKING = 30
  }
}
