import { createAudioPlayer, setAudioModeAsync, type AudioStatus } from "expo-audio";
import { Vibration } from "react-native";
import { playWorkoutRestAlert } from "@/lib/workoutRestAlert";

jest.mock("expo-audio", () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(),
}));

const play = jest.fn();
const removePlayer = jest.fn();
const removeListener = jest.fn();
let sendStatus: (status: Partial<AudioStatus>) => void;
const player = {
  isLoaded: false,
  play,
  remove: removePlayer,
  addListener: jest.fn((_event, listener) => {
    sendStatus = listener;
    return { remove: removeListener };
  }),
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Vibration, "vibrate").mockImplementation(() => {});
  player.isLoaded = false;
  (createAudioPlayer as jest.Mock).mockReturnValue(player);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test("waits for the sound to load and plays once alongside other audio", async () => {
  await playWorkoutRestAlert();

  expect(setAudioModeAsync).toHaveBeenCalledWith(expect.objectContaining({
    interruptionMode: "mixWithOthers",
    playsInSilentMode: true,
  }));
  expect(Vibration.vibrate).toHaveBeenCalledTimes(1);
  expect(play).not.toHaveBeenCalled();

  sendStatus({ isLoaded: true });
  sendStatus({ isLoaded: true });
  expect(play).toHaveBeenCalledTimes(1);

  sendStatus({ didJustFinish: true });
  jest.runOnlyPendingTimers();
  expect(removeListener).toHaveBeenCalledTimes(1);
  expect(removePlayer).toHaveBeenCalledTimes(1);
});

test("plays an already loaded sound and releases it if playback never reports finishing", async () => {
  player.isLoaded = true;
  await playWorkoutRestAlert();
  expect(play).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(30_000);
  expect(removeListener).toHaveBeenCalledTimes(1);
  expect(removePlayer).toHaveBeenCalledTimes(1);
});
