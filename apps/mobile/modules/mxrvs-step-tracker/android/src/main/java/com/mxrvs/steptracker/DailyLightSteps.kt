package com.mxrvs.steptracker

import java.util.ArrayDeque
import kotlin.math.abs
import kotlin.math.max

// Same cadence and amplitude thresholds as the indoor cardio detector.
internal class LightStepDetector {
  private var lastSample: Long? = null
  private var smoothed = 0.0
  private var baseline = 0.0
  private var armed = true
  private var lastPeak: Long? = null
  private var lastInterval: Long? = null
  private val pendingPeaks = mutableListOf<Long>()
  private var confirmed = false

  fun reset() {
    lastSample = null
    armed = true
    resetRhythm()
  }

  private fun resetRhythm() {
    lastPeak = null
    lastInterval = null
    pendingPeaks.clear()
    confirmed = false
  }

  fun sample(magnitudeG: Double, timeMs: Long): List<Long> {
    if (!magnitudeG.isFinite()) return emptyList()
    val previousSample = lastSample
    val elapsed = previousSample?.let { timeMs - it } ?: 0L
    if (previousSample == null || elapsed < 0 || elapsed > 250) {
      reset()
      lastSample = timeMs
      smoothed = magnitudeG
      baseline = magnitudeG
      return emptyList()
    }
    if (elapsed == 0L) return emptyList()
    lastSample = timeMs

    smoothed += (magnitudeG - smoothed) * elapsed / (35.0 + elapsed)
    baseline += (smoothed - baseline) * elapsed / (650.0 + elapsed)
    val movement = smoothed - baseline
    if (movement < -0.012) armed = true
    if (!armed || movement < 0.028) return emptyList()
    armed = false

    val interval = lastPeak?.let { timeMs - it }
    val previousInterval = lastInterval
    if (interval == null || interval !in 280L..1600L ||
      (previousInterval != null && abs(interval - previousInterval) > max(220.0, previousInterval * 0.45))
    ) {
      resetRhythm()
    } else {
      lastInterval = interval
    }
    lastPeak = timeMs
    if (confirmed) return listOf(timeMs)
    pendingPeaks.add(timeMs)
    if (pendingPeaks.size < 3) return emptyList()
    confirmed = true
    return pendingPeaks.toList().also { pendingPeaks.clear() }
  }
}

internal const val LIGHT_STEP_CONFIRMATION_MS = 20_000L

// Use the first activity reading after the motion so a stale walking reading
// cannot keep counting movement after the user sits down.
internal class LightStepActivityEvidence {
  private data class Sample(val timeMs: Long, val walking: Boolean)
  private val samples = ArrayDeque<Sample>()

  @Synchronized
  fun record(timeMs: Long, walking: Boolean) {
    if (samples.peekLast()?.let { timeMs <= it.timeMs } == true) return
    samples.addLast(Sample(timeMs, walking))
    while (timeMs - samples.first.timeMs > LIGHT_STEP_CONFIRMATION_MS * 3) samples.removeFirst()
  }

  @Synchronized
  fun confirmsWalking(timeMs: Long): Boolean =
    samples.firstOrNull { it.timeMs >= timeMs }?.let {
      it.walking && it.timeMs - timeMs <= LIGHT_STEP_CONFIRMATION_MS
    } ?: false

  @Synchronized
  fun reset() {
    samples.clear()
  }
}

// Hardware already contributes to the daily total. Only emit unmatched motion
// detections after allowing time for a hardware batch and an activity reading.
internal class DailyLightSteps {
  private data class HardwareBatch(val timeMs: Long, var steps: Int)

  private val motionSteps = ArrayDeque<Long>()
  private val hardware = ArrayDeque<HardwareBatch>()

  fun reset() {
    motionSteps.clear()
    hardware.clear()
  }

  fun addMotion(timeMs: Long) {
    val closest = hardware.asSequence()
      .filter { overlaps(timeMs, it.timeMs) }
      .minByOrNull { abs(it.timeMs - timeMs) }
    if (closest != null) {
      if (--closest.steps == 0) hardware.remove(closest)
      return
    }
    motionSteps.addLast(timeMs)
  }

  fun addHardware(steps: Int, timeMs: Long) {
    var remaining = steps
    val match = motionSteps.descendingIterator()
    while (remaining > 0 && match.hasNext()) {
      if (!overlaps(match.next(), timeMs)) continue
      match.remove()
      remaining--
    }
    if (remaining > 0) hardware.addLast(HardwareBatch(timeMs, remaining))
  }

  fun flush(nowMs: Long, addStep: (Long) -> Unit) {
    while (motionSteps.isNotEmpty() && nowMs - motionSteps.first >= LIGHT_STEP_CONFIRMATION_MS) {
      addStep(motionSteps.removeFirst())
    }
    while (hardware.isNotEmpty() && nowMs - hardware.first.timeMs > BATCH_WINDOW_MS) {
      hardware.removeFirst()
    }
  }

  private fun overlaps(motionTimeMs: Long, hardwareTimeMs: Long) =
    motionTimeMs in (hardwareTimeMs - BATCH_WINDOW_MS)..(hardwareTimeMs + 350L)

  private companion object {
    const val BATCH_WINDOW_MS = 12_000L
  }
}
