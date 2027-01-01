import { createIndoorStepDetector } from "../lib/indoorStepDetector";

function measure(seconds: number, signal: (time: number) => number) {
  const detector = createIndoorStepDetector();
  let steps = 0;
  for (let index = 0; index < seconds * 40; index++) {
    const timestamp = index / 40;
    const amplitude = signal(timestamp);
    steps += detector.sample({ x: amplitude * 0.6, y: amplitude * 0.8, z: 0, timestamp });
  }
  return steps;
}

it("counts regularly spaced light footfalls at walking cadence", () => {
  expect(measure(10, (t) => 1 + 0.055 * Math.sin(2 * Math.PI * t / 0.625))).toBe(16);
});

it("ignores sensor noise, isolated bumps and fast treadmill vibrations", () => {
  expect(measure(5, (t) => 1 + 0.006 * Math.sin(t * 57))).toBe(0);
  expect(measure(5, (t) => Math.abs(t - 1.4) < 0.1 ? 1.35 : 1)).toBe(0);
  expect(measure(5, (t) => 1 + 0.14 * Math.sin(2 * Math.PI * t * 8))).toBe(0);
});
