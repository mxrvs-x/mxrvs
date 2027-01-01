package com.mxrvs.steptracker

import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class DailyLightStepsTest {
  @Test
  fun `recognizes light walking and ignores vibration and isolated bumps`() {
    assertEquals(16, countMotion(10_000) { time -> 1.0 + 0.055 * sin(2 * PI * time / 625) })
    assertEquals(0, countMotion(5_000) { time -> 1.0 + 0.14 * sin(2 * PI * time / 125) })
    assertEquals(0, countMotion(5_000) { time -> if (time in 1300..1500) 1.35 else 1.0 })
  }

  @Test
  fun `only contributes steps missed by the hardware batch`() {
    val steps = DailyLightSteps()
    val added = mutableListOf<Long>()
    listOf(1_000L, 1_600L, 2_200L, 2_800L, 3_400L).forEach(steps::addMotion)

    steps.flush(9_000) { added.add(it) }
    assertEquals(emptyList<Long>(), added)
    steps.addHardware(3, 3_450)
    steps.flush(24_000) { added.add(it) }
    assertEquals(listOf(1_000L, 1_600L), added)
  }

  @Test
  fun `matches hardware readings that arrive before cadence is confirmed`() {
    val steps = DailyLightSteps()
    val added = mutableListOf<Long>()
    steps.addHardware(1, 1_050)
    steps.addHardware(1, 1_650)
    listOf(1_000L, 1_600L, 2_200L).forEach(steps::addMotion)

    steps.flush(23_000) { added.add(it) }
    assertEquals(listOf(2_200L), added)
  }

  @Test
  fun `clears unconfirmed counts when the owner changes`() {
    val steps = DailyLightSteps()
    val added = mutableListOf<Long>()
    steps.addMotion(1_000)
    steps.reset()
    steps.addMotion(2_000)
    steps.flush(22_000) { added.add(it) }
    assertEquals(listOf(2_000L), added)
  }

  @Test
  fun `rejects rhythmic seated motion after walking and accepts later confirmed walking`() {
    val steps = DailyLightSteps()
    val evidence = LightStepActivityEvidence()
    val added = mutableListOf<Long>()
    evidence.record(500, walking = true)
    listOf(1_000L, 1_600L, 2_200L, 8_000L, 8_600L).forEach(steps::addMotion)
    evidence.record(3_000, walking = false)
    evidence.record(10_000, walking = true)
    steps.flush(30_000) { if (evidence.confirmsWalking(it)) added.add(it) }
    assertEquals(listOf(8_000L, 8_600L), added)
  }

  @Test
  fun `requires a timely walking reading after the motion`() {
    val evidence = LightStepActivityEvidence()
    evidence.record(1_000, walking = true)
    assertEquals(false, evidence.confirmsWalking(2_000))
    evidence.record(24_000, walking = true)
    assertEquals(false, evidence.confirmsWalking(2_000))
    assertEquals(true, evidence.confirmsWalking(11_000))
    evidence.reset()
    assertEquals(false, evidence.confirmsWalking(11_000))
  }

  private fun countMotion(lengthMs: Int, magnitude: (Int) -> Double): Int {
    val detector = LightStepDetector()
    // The Android service requests 40 ms samples.
    return (0 until lengthMs step 40).sumOf { detector.sample(magnitude(it), it.toLong()).size }
  }
}
