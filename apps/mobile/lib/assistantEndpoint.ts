export function mobileAssistantEndpoint() {
  try {
    const url = new URL(process.env.EXPO_PUBLIC_AI_API_URL ?? "");
    if (!url.username && !url.password &&
        (url.protocol === "https:" || (__DEV__ && url.protocol === "http:"))) return url.href;
  } catch {
    return "";
  }
  return "";
}
