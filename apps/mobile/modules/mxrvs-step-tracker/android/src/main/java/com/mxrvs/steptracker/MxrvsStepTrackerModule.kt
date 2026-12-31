package com.mxrvs.steptracker

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MxrvsStepTrackerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MxrvsStepTracker")

    AsyncFunction("setSleepWidgetOwnerAsync") { owner: String?, legacy: String? ->
      SleepWidgetStore.setOwner(context, owner, legacy)
      SleepWidgetProvider.updateAll(context)
    }

    AsyncFunction("getSleepRecordingAsync") { owner: String ->
      SleepWidgetStore.read(context, owner)
    }

    AsyncFunction("setSleepCutoffAsync") { owner: String, cutoff: Int ->
      SleepWidgetStore.setCutoff(context, owner, cutoff)
    }

    AsyncFunction("getSleepCutoffAsync") { owner: String ->
      SleepWidgetStore.cutoff(context, owner)
    }

    AsyncFunction("replaceSleepRecordingAsync") { owner: String, expected: String?, next: String? ->
      val saved = SleepWidgetStore.replace(context, owner, expected, next)
      if (saved) SleepWidgetProvider.updateAll(context)
      saved
    }

    AsyncFunction("isAvailableAsync") {
      StepCounterService.isSensorAvailable(context)
    }

    AsyncFunction("hasActivityPermissionAsync") {
      StepCounterService.hasActivityPermission(context)
    }

    AsyncFunction("getSnapshotAsync") {
      StepTrackerStore.snapshot(context)
    }

    AsyncFunction("startAsync") {
      StepCounterService.start(context)
      StepTrackerStore.snapshot(context)
    }

    AsyncFunction("stopAsync") {
      StepCounterService.stop(context)
      StepTrackerStore.snapshot(context)
    }

    AsyncFunction("setBodyMetricsAsync") { weightKg: Double?, heightCm: Double? ->
      StepTrackerStore.setBodyMetrics(context, weightKg, heightCm)
      ActivityWidgetProvider.updateAll(context)
      StepTrackerStore.snapshot(context)
    }

    AsyncFunction("setActivityOwnerAsync") { owner: String? ->
      StepTrackerStore.setOwner(context, owner)
      ActivityWidgetProvider.updateAll(context)
    }

    AsyncFunction("archiveOwnedActivityAsync") { owner: String ->
      StepTrackerStore.archiveCurrentActivity(context, owner)
    }

    AsyncFunction("getOwnedArchivedActivitiesAsync") { owner: String ->
      StepTrackerStore.getArchivedActivities(context, owner)
    }

    AsyncFunction("removeOwnedArchivedActivityAsync") { owner: String, activityDate: String, syncedSteps: Int ->
      StepTrackerStore.removeArchivedActivity(context, owner, activityDate, syncedSteps)
    }
  }
}
