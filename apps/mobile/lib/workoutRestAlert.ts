import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { Vibration } from "react-native";

export async function playWorkoutRestAlert() {
  Vibration.vibrate([0, 500, 250, 500, 250, 700]);

  let player: ReturnType<typeof createAudioPlayer> | undefined;
  let subscription: { remove: () => void } | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  let started = false;

  function release() {
    clearTimeout(releaseTimer);
    subscription?.remove();
    player?.remove();
    player = undefined;
  }

  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldPlayInBackground: false,
      interruptionMode: "mixWithOthers",
      shouldRouteThroughEarpiece: false,
    });

    const sound = createAudioPlayer(require("@/assets/sounds/timer-complete.mp3"));
    player = sound;

    function play() {
      if (started) return;
      started = true;
      try {
        sound.play();
      } catch (error) {
        release();
        console.warn("Could not play workout rest sound:", error);
      }
    }

    subscription = sound.addListener("playbackStatusUpdate", (status) => {
      if (status.didJustFinish) release();
      else if (status.isLoaded) play();
    });
    // Release the player even when an interrupted or failed clip never reports completion.
    releaseTimer = setTimeout(release, 30_000);
    if (sound.isLoaded) play();
  } catch (error) {
    release();
    console.warn("Could not prepare workout rest sound:", error);
  }
}
