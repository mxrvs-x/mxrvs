package com.mxrvs.steptracker

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.Calendar

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class StepTrackerStoreTest {
  private lateinit var context: Context

  @Before
  fun setUp() {
    context = ApplicationProvider.getApplicationContext()
    clearPreferences()
  }

  @After
  fun tearDown() {
    clearPreferences()
  }

  @Test
  fun `records sensor deltas and survives a hardware counter reset`() {
    assertEquals(0, StepTrackerStore.recordSensorTotal(context, 100))
    assertEquals(7, StepTrackerStore.recordSensorTotal(context, 107))
    assertEquals(7, StepTrackerStore.getSteps(context))

    assertEquals(0, StepTrackerStore.recordSensorTotal(context, 3))
    assertEquals(5, StepTrackerStore.recordSensorTotal(context, 8))
    assertEquals(12, StepTrackerStore.getSteps(context))
  }

  @Test
  fun `updates the sensor baseline without counting vehicle steps`() {
    StepTrackerStore.recordSensorTotal(context, 100)
    assertEquals(
      0,
      StepTrackerStore.recordSensorTotal(context, 120, countSteps = false)
    )
    assertEquals(5, StepTrackerStore.recordSensorTotal(context, 125))
    assertEquals(5, StepTrackerStore.getSteps(context))
  }

  @Test
  fun `records step detector events and ignores them while in a vehicle`() {
    assertEquals(1, StepTrackerStore.recordDetectedSteps(context, 1))
    assertEquals(2, StepTrackerStore.recordDetectedSteps(context, 2))
    assertEquals(
      0,
      StepTrackerStore.recordDetectedSteps(context, 1, countSteps = false)
    )
    assertEquals(3, StepTrackerStore.getSteps(context))
  }

  @Test
  fun `snapshot applies body metrics and tracking state`() {
    StepTrackerStore.setEnabled(context, true)
    StepTrackerStore.setBodyMetrics(context, 70.0, 180.0)
    StepTrackerStore.recordSensorTotal(context, 100)
    StepTrackerStore.recordSensorTotal(context, 110)

    val snapshot = StepTrackerStore.snapshot(context)
    assertEquals(10, snapshot["steps"])
    assertEquals(6, snapshot["movingSeconds"])
    assertEquals(70.0, snapshot["weightKg"] as Double, 0.001)
    assertEquals(180.0, snapshot["heightCm"] as Double, 0.001)
    assertTrue(snapshot["trackingEnabled"] as Boolean)
    assertTrue((snapshot["distanceKm"] as Double) > 0.0)
    assertTrue((snapshot["caloriesBurned"] as Int) >= 0)
  }

  @Test
  fun `invalid body metrics are removed from the snapshot`() {
    StepTrackerStore.setBodyMetrics(context, 70.0, 180.0)
    StepTrackerStore.setBodyMetrics(context, 0.0, null)

    val snapshot = StepTrackerStore.snapshot(context)
    assertNull(snapshot["weightKg"])
    assertNull(snapshot["heightCm"])
  }

  @Test
  fun `re-archiving a date replaces its checkpoint and removal respects newer steps`() {
    StepTrackerStore.setOwner(context, "user-1")
    StepTrackerStore.setBodyMetrics(context, 70.0, 180.0)
    StepTrackerStore.recordSensorTotal(context, 100)
    StepTrackerStore.recordSensorTotal(context, 110)
    StepTrackerStore.archiveCurrentActivity(context, "user-1")

    StepTrackerStore.recordSensorTotal(context, 115)
    StepTrackerStore.archiveCurrentActivity(context, "user-1")

    val archived = StepTrackerStore.getArchivedActivities(context, "user-1")
    assertEquals(1, archived.size)
    assertEquals(StepTrackerStore.todayKey(), archived[0]["activityDate"])
    assertEquals(15, archived[0]["steps"])
    assertTrue((archived[0]["durationSeconds"] as Int) > 0)
    assertTrue((archived[0]["caloriesBurned"] as Double) > 0.0)

    StepTrackerStore.removeArchivedActivity(
      context,
      "user-1",
      StepTrackerStore.todayKey(),
      syncedSteps = 10
    )
    assertEquals(1, StepTrackerStore.getArchivedActivities(context, "user-1").size)

    StepTrackerStore.removeArchivedActivity(
      context,
      "user-1",
      StepTrackerStore.todayKey(),
      syncedSteps = 15
    )
    assertTrue(StepTrackerStore.getArchivedActivities(context, "user-1").isEmpty())
  }

  @Test
  fun `keeps current steps and archives separate across account switches`() {
    StepTrackerStore.recordSensorTotal(context, 10)
    StepTrackerStore.recordSensorTotal(context, 15)
    StepTrackerStore.setOwner(context, "user-1")
    assertEquals(0, StepTrackerStore.getSteps(context))
    assertTrue(StepTrackerStore.getArchivedActivities(context, "user-1").isEmpty())

    StepTrackerStore.recordSensorTotal(context, 100)
    StepTrackerStore.recordSensorTotal(context, 110)
    StepTrackerStore.setOwner(context, "user-2")
    assertEquals(0, StepTrackerStore.getSteps(context))
    assertEquals(10, StepTrackerStore.getArchivedActivities(context, "user-1").single()["steps"])
    assertTrue(StepTrackerStore.getArchivedActivities(context, "user-2").isEmpty())

    StepTrackerStore.recordSensorTotal(context, 115)
    StepTrackerStore.recordSensorTotal(context, 120)
    StepTrackerStore.archiveCurrentActivity(context, "user-2")
    StepTrackerStore.removeArchivedActivity(context, "user-2", StepTrackerStore.todayKey(), 5)
    assertEquals(10, StepTrackerStore.getArchivedActivities(context, "user-1").single()["steps"])

    StepTrackerStore.setOwner(context, "user-1")
    assertEquals(10, StepTrackerStore.getSteps(context))
    assertEquals(0, StepTrackerStore.recordSensorTotal(context, 125))
  }

  @Test
  fun `stores vehicle state and update timestamp`() {
    val now = System.currentTimeMillis()
    StepTrackerStore.setInVehicle(context, true, now)
    assertTrue(StepTrackerStore.isInVehicle(context, now + 1_000L))
    assertEquals(now, StepTrackerStore.snapshot(context)["vehicleActivityUpdatedAt"])

    StepTrackerStore.setInVehicle(context, false, now + 2_000L)
    assertFalse(StepTrackerStore.isInVehicle(context))
  }

  @Test
  fun `expires a stale vehicle state so walking can recover`() {
    StepTrackerStore.setInVehicle(context, true, 1_000L)

    assertTrue(StepTrackerStore.isInVehicle(context, 2_000L))
    assertFalse(StepTrackerStore.isInVehicle(context, 5 * 60 * 1000L + 1_001L))
    assertFalse(StepTrackerStore.isInVehicle(context, 5 * 60 * 1000L + 2_000L))
  }

  @Test
  fun `keeps a confirmed ride through a single walking sample and ignores older activity updates`() {
    val enteredAt = 1_000L
    StepTrackerStore.setInVehicle(context, true, enteredAt, confirmed = true)
    val duringRide = enteredAt + 6 * 60_000L

    StepTrackerStore.recordActivitySample(context, vehicle = false, walking = true, sampledAt = duringRide)
    assertTrue(StepTrackerStore.isInVehicle(context, duringRide))
    StepTrackerStore.recordActivitySample(context, vehicle = false, walking = false, sampledAt = duringRide + 5_000L)
    StepTrackerStore.recordActivitySample(context, vehicle = false, walking = true, sampledAt = duringRide + 15_000L)
    assertTrue(StepTrackerStore.isInVehicle(context, duringRide + 15_000L))
    StepTrackerStore.recordActivitySample(context, vehicle = false, walking = true, sampledAt = duringRide + 30_000L)
    StepTrackerStore.recordActivitySample(context, vehicle = true, walking = false, sampledAt = duringRide + 20_000L)
    assertFalse(StepTrackerStore.isInVehicle(context, duringRide + 30_001L))
  }

  @Test
  fun `discards a mixed counter batch and delayed detector event after exiting a vehicle`() {
    val start = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, 12)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    StepTrackerStore.recordSensorTotal(context, 100, start)
    assertEquals(5, StepTrackerStore.recordSensorTotal(context, 105, start + 1_000L))
    StepTrackerStore.setInVehicle(context, true, start + 2_000L, confirmed = true)
    assertEquals(0, StepTrackerStore.recordSensorTotal(context, 120, start + 5_000L))
    StepTrackerStore.setInVehicle(context, false, start + 10_000L, confirmed = true)

    assertEquals(0, StepTrackerStore.recordDetectedSteps(context, 1, start + 9_000L))
    assertEquals(0, StepTrackerStore.recordSensorTotal(context, 135, start + 11_000L))
    assertEquals(3, StepTrackerStore.recordSensorTotal(context, 138, start + 13_000L))
    assertEquals(1, StepTrackerStore.recordDetectedSteps(context, 1, start + 14_000L))
    assertEquals(9, StepTrackerStore.getSteps(context))
  }

  @Test
  fun `widget refreshes for first render step changes or elapsed time`() {
    assertTrue(StepTrackerStore.shouldRefreshWidget(context, steps = 0, nowMs = 1_000L))
    StepTrackerStore.markWidgetRefreshed(context, steps = 10, nowMs = 1_000L)

    assertFalse(StepTrackerStore.shouldRefreshWidget(context, steps = 14, nowMs = 20_000L))
    assertTrue(StepTrackerStore.shouldRefreshWidget(context, steps = 15, nowMs = 20_000L))
    assertTrue(StepTrackerStore.shouldRefreshWidget(context, steps = 10, nowMs = 31_000L))
  }

  private fun clearPreferences() {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit().clear().commit()
    context.createDeviceProtectedStorageContext()
      .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit().clear().commit()
  }

  companion object {
    private const val PREFS_NAME = "mxrvs_native_step_tracker"
  }
}
