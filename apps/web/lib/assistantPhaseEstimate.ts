import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVITY_LEVELS, estimatePhaseTargets, type PhaseKind } from "../../mobile/lib/fitnessPhases";
import { describeFitnessActivity, fitnessMacroContext, readFitnessActivity, readPersonalFitness } from "../../mobile/lib/personalFitnessData";

export async function estimatePhaseWithHera(
  client: SupabaseClient, owner: string, date: string, phase: PhaseKind,
  complete: (payload: Record<string, unknown>) => Promise<Response>,
) {
  const [profile, activity] = await Promise.all([
    readPersonalFitness(client, owner, date),
    readFitnessActivity(client, owner, date),
  ]);
  if (profile.bmr === null) {
    return { status: 422, body: { error: "HERA needs a valid age, formula sex, height, and logged weight to estimate BMR. Check your Profile or enter targets manually." } };
  }
  if (activity.loggedStepDays === null || activity.workouts === null || activity.cardio === null) {
    return { status: 502, body: { error: "HERA couldn’t read all three activity histories. Try again or use the manual calculator." } };
  }
  const minimumStepDays = Math.ceil(activity.days / 2);
  if (activity.loggedStepDays < minimumStepDays || activity.averageSteps === null) {
    return { status: 422, body: { error: `HERA found step totals for ${activity.loggedStepDays} of the last ${activity.days} days. It needs at least ${minimumStepDays} logged days to estimate overall activity. You can still select an activity level manually.` } };
  }

  const response = await complete({
    max_completion_tokens: 700,
    reasoning_format: "hidden",
    messages: [
      {
        role: "system",
        content: `You are HERA. Classify the user's typical whole-day activity using only the supplied ${activity.days}-day summary. Consider step coverage, workout frequency and minutes, and cardio frequency and minutes together. Walking or running in cardio may already be included in step totals. Never add them together as independent expenditure. Missing days are unknown and steps averaged over logged days may be unrepresentative. Consider the higher multiplier only when sustained daily movement and training support it. Choose the lower plausible multiplier if the evidence is borderline. Return the multiplier and explain your choice in two or three complete sentences grounded in the supplied summary. Do not estimate calories or infer unlogged activity.`,
      },
      { role: "user", content: JSON.stringify({ activity, levels: ACTIVITY_LEVELS }) },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "activity_estimate", strict: true,
        schema: {
          type: "object", additionalProperties: false,
          properties: {
            multiplier: { type: "string", enum: ACTIVITY_LEVELS.map(({ factor }) => String(factor)) },
            explanation: { type: "string" },
          },
          required: ["multiplier", "explanation"],
        },
      },
    },
  });
  if (response.status === 429) {
    return { status: 429, body: { error: "HERA reached its request limit. Try again later or use the manual calculator." } };
  }
  if (!response.ok) {
    console.warn("Groq phase estimate failed", { status: response.status });
    return { status: 502, body: { error: "HERA is temporarily unavailable. Try again or use the manual calculator." } };
  }
  const completion = await response.json();
  const choice = completion.choices?.[0];
  if (choice?.finish_reason === "length") {
    return { status: 502, body: { error: "HERA’s activity explanation was incomplete. Try the estimate again." } };
  }
  const selection = JSON.parse(choice?.message?.content ?? "null");
  const level = ACTIVITY_LEVELS.find(({ factor }) => String(factor) === selection?.multiplier);
  const explanation = typeof selection?.explanation === "string" ? selection.explanation.trim() : "";
  if (!level || !explanation) {
    return { status: 502, body: { error: "HERA didn’t return a usable activity estimate. Try again or use the manual calculator." } };
  }

  try {
    const estimate = estimatePhaseTargets({
      phase, age: String(profile.age), sex: profile.formulaSex ?? "",
      weight: String(profile.referenceWeightKg), height: String(profile.heightCm), activity: String(level.factor),
      macroContext: fitnessMacroContext(profile, activity),
    }, date, [], { explanation, activitySummary: describeFitnessActivity(activity) });
    return { status: 200, body: { estimate } };
  } catch (error) {
    return { status: 422, body: { error: (error as Error).message } };
  }
}
