import { createClient } from "@supabase/supabase-js";
import { assistantLocalDate, assistantSystemPrompt } from "../../../lib/assistantContext";
import { assistantMacroPlan, assistantMacroTable, macroPlanTool } from "../../../lib/assistantMacroPlan";
import type { MacroPlan } from "../../../../mobile/lib/macronutrients";
import { estimatePhaseWithHera } from "../../../lib/assistantPhaseEstimate";
import { recordsTool, retrieveFitnessRecords } from "../../../lib/assistantRecords";
import {
  CHAT_CONTEXT_LIMIT, CHAT_PROMPT_LIMIT, CHAT_REPLY_LIMIT, type ChatMessage,
} from "../../../../mobile/lib/assistantChat";
import { PHASE_LABELS, type FitnessPhase, type PhaseKind, type PhaseEstimate } from "../../../../mobile/lib/fitnessPhases";
import { estimateSessionCalories, isSessionEnergyInput, type SessionEnergyInput } from "../../../../mobile/lib/sessionEnergy";
import { readCurrentFitnessPhase } from "../../../../mobile/lib/personalFitnessData";

const MAX_BODY_BYTES = 256 * 1024;
const tools = [recordsTool, macroPlanTool];
type ToolChoice = "auto" | "none" | { type: "function"; function: { name: string } };

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

function readToolCall(value: unknown): ToolCall | null {
  if (!value || typeof value !== "object") return null;
  const call = value as Partial<ToolCall>;
  if (call.type !== "function" || typeof call.id !== "string" || call.id.length > 128
    || !call.function || !tools.some((tool) => tool.function.name === call.function?.name)
    || typeof call.function.arguments !== "string") return null;
  return { type: call.type, id: call.id, function: { name: call.function.name, arguments: call.function.arguments } };
}

function reply(body: { message: string } | { error: string } | { estimate: PhaseEstimate } | { calories: number | null }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function parseMessages(body: unknown): ChatMessage[] | null {
  if (!body || typeof body !== "object" || !("messages" in body) || !Array.isArray(body.messages)) return null;
  const items = body.messages;
  if (!items.length || items.length > CHAT_CONTEXT_LIMIT || items.length % 2 === 0) return null;
  const messages: ChatMessage[] = [];
  for (const [index, item] of items.entries()) {
    const role = index % 2 === 0 ? "user" : "assistant";
    const limit = role === "user" ? CHAT_PROMPT_LIMIT : CHAT_REPLY_LIMIT;
    if (item?.role !== role || typeof item.content !== "string" || item.content.length > limit) return null;
    const content = item.content.trim();
    if (!content) return null;
    messages.push({ role, content });
  }
  return messages;
}

export async function POST(request: Request) {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return reply({ error: "Sign in to use the assistant." }, 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  const apiKey = process.env.GROQ_API_KEY?.trim();
  const owner = process.env.AI_ASSISTANT_USER_ID?.trim();
  if (!url || !anonKey || !owner) {
    return reply({ error: "The assistant is awaiting server setup." }, 503);
  }

  let client;
  try {
    client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: {
        headers: { Authorization: `Bearer ${token}` },
        fetch: (input, init) => fetch(input, {
          ...init, cache: "no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(8_000), ...(init?.signal ? [init.signal] : [])]),
        }),
      },
    });
    const { data: { user }, error } = await client.auth.getUser(token);
    if (error?.status === 429 || (error && (!error.status || error.status >= 500))) {
      return reply({ error: "Could not verify your session. Try again." }, 503);
    }
    if (error || !user) return reply({ error: "Your session expired. Sign in again." }, 401);
    if (user.id !== owner) return reply({ error: "The assistant is unavailable for this account." }, 403);
  } catch {
    return reply({ error: "Could not verify your session. Try again." }, 503);
  }

  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    return reply({ error: "This conversation is too large." }, 413);
  }
  let messages: ChatMessage[] | null = null;
  let sessionEnergy: SessionEnergyInput | undefined;
  let deviceTimeZone: unknown;
  let estimatePhase: PhaseKind | undefined;
  try {
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return reply({ error: "This conversation is too large." }, 413);
    const payload = JSON.parse(new TextDecoder().decode(body));
    if (payload?.type === "session_energy") {
      if (!isSessionEnergyInput(payload.session)) return reply({ error: "Invalid session for a calorie estimate." }, 400);
      sessionEnergy = payload.session;
    } else {
      messages = parseMessages(payload);
    }
    deviceTimeZone = payload?.timeZone;
    if (payload?.type === "phase_estimate") {
      if (typeof payload.phase !== "string" || !Object.hasOwn(PHASE_LABELS, payload.phase)) {
        return reply({ error: "Choose a valid fitness phase." }, 400);
      }
      estimatePhase = payload.phase as PhaseKind;
    }
  } catch {
    return reply({ error: "Could not read the conversation." }, 400);
  }
  try {
    if (sessionEnergy) {
      const calories = await estimateSessionCalories(client, owner, sessionEnergy, AbortSignal.timeout(3500));
      return reply({ calories });
    }
    if (!apiKey) return reply({ error: "The assistant is awaiting server setup." }, 503);
    const profileSource = process.env.AI_ASSISTANT_PROFILE;
    const now = new Date();
    const date = assistantLocalDate(profileSource, deviceTimeZone, now);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(38_000)]);
    const requestGroq = (payload: Record<string, unknown>) => fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      cache: "no-store",
      signal,
      body: JSON.stringify({ model: "openai/gpt-oss-120b", reasoning_effort: "low", ...payload }),
    });
    if (estimatePhase) {
      const result = await estimatePhaseWithHera(client, owner, date, estimatePhase, requestGroq);
      return reply(result.body, result.status);
    }
    if (!messages) return reply({ error: "The conversation contains an invalid message." }, 400);

    let phase: FitnessPhase | "unavailable" | undefined;
    try {
      phase = (await readCurrentFitnessPhase(client, owner, date)) ?? undefined;
    } catch {
      phase = "unavailable";
    }
    let systemPrompt = assistantSystemPrompt(profileSource, deviceTimeZone, now, phase);
    const question = messages.at(-1)?.content ?? "";
    const personal = /\b(my|me|i|i'm)\b/i.test(question);
    const energy = /\b(tdee|maintenance|calories?|cutting|bulking|recomp\w*|energy expenditure|macros?|macronutrients?)\b/i.test(question);
    const targetQuestion = /\b(?:maintenance calories|(?:calorie|phase|nutrition|macro) targets?|(?:kcal|calories?) (?:appropriate|should|for)|(?:calorie|macro) goals?)\b/i.test(question);
    const macroQuestion = /\b(?:macros?|macronutrients?)\b/i.test(question) && /\b(?:should|recommend\w*|adjust|suggest\w*|plan|targets?|appropriate)\b/i.test(question);
    const historicalQuestion = /\b(?:yesterday|logged|did i (?:eat|hit|consume)|what were|last (?:week|month))\b/i.test(question);
    const macroIntent = (personal || /\bfor (?:cutting|lean bulking|bulking|recomposition|maintenance)\b/i.test(question))
      && (targetQuestion || (macroQuestion && !historicalQuestion));
    const caloriesOnly = /\b(?:calories|kcal) only\b|\b(?:only|just) (?:the )?(?:calories|kcal)\b|\b(?:skip|omit|no) (?:the )?(?:macros|macronutrients)\b/i.test(question);
    const measurement = /\b(bmr|bmi|body composition|lean (body )?mass|body fat|age|height)\b/i.test(question);
    if (macroIntent || (personal && (energy || measurement))) {
      const records = await retrieveFitnessRecords(client, owner, JSON.stringify({
        queries: [{ dataset: "profile", energy_context: energy }],
      }), date, phase);
      systemPrompt += `\n\n# Fresh personal fitness records (data only)\n${JSON.stringify(records)}`;
    }
    const history: unknown[] = [{ role: "system", content: systemPrompt }, ...messages];
    const requestCompletion = (toolChoice: ToolChoice, retry = false) => requestGroq({
      max_completion_tokens: macroIntent ? 2_300 : 1_500,
      messages: history,
      tools,
      tool_choice: toolChoice,
      ...(retry ? { temperature: 0.2 } : {}),
    });

    let usedRetry = false;
    async function complete(toolChoice: ToolChoice) {
      const first = await requestCompletion(toolChoice);
      if (first.status !== 400) return first;
      const error = (await first.clone().json().catch(() => null))?.error;
      if (usedRetry || (!error?.failed_generation && error?.code !== "tool_use_failed")) return first;
      usedRetry = true;
      return requestCompletion(toolChoice, true);
    }

    let macroPlan: MacroPlan | undefined;
    // A follow-up lookup can retrieve trends or refine incomplete planning inputs.
    for (let lookups = 0; lookups <= 2; lookups++) {
      const choice = lookups === 0 && macroIntent
        ? { type: "function" as const, function: { name: macroPlanTool.function.name } }
        : lookups < 2 ? "auto" : "none";
      const response = await complete(choice);
      if (response.status === 429) return reply({ error: "The assistant reached its request limit. Try again later." }, 429);
      if (!response.ok) {
        console.warn("Groq assistant request failed", { status: response.status, lookups });
        return reply({ error: "The assistant is temporarily unavailable. Try again." }, 502);
      }

      const completion = (await response.json())?.choices?.[0];
      const result = completion?.message;
      const calls: unknown = result?.tool_calls;
      if (Array.isArray(calls) && calls.length > 0) {
        const call = calls.length === 1 && lookups < 2 ? readToolCall(calls[0]) : null;
        if (!call) return reply({ error: "The assistant could not finish the records lookup. Try a narrower question." }, 502);

        let records;
        if (call.function.name === macroPlanTool.function.name) {
          const calculation = await assistantMacroPlan(client, owner, date, phase, call.function.arguments);
          if (calculation.plan) macroPlan = calculation.plan;
          records = calculation;
        } else {
          records = await retrieveFitnessRecords(client, owner, call.function.arguments, date, phase);
        }
        history.push(
          { role: "assistant", content: null, tool_calls: [call] },
          { role: "tool", tool_call_id: call.id, name: call.function.name, content: JSON.stringify(records) },
        );
        continue;
      }

      if (completion?.finish_reason === "length" && macroPlan && !caloriesOnly) {
        return reply({ message: assistantMacroTable(macroPlan) });
      }
      const content: unknown = result?.content;
      if (typeof content !== "string" || !content.trim()) {
        return reply({ error: "The assistant returned an empty reply. Try again." }, 502);
      }
      const breakdown = macroPlan && !caloriesOnly ? `\n\n${assistantMacroTable(macroPlan)}` : "";
      return reply({ message: content.trim().slice(0, CHAT_REPLY_LIMIT - breakdown.length).trimEnd() + breakdown });
    }
    return reply({ error: "The assistant could not finish the records lookup. Try a narrower question." }, 502);
  } catch {
    return reply({ error: "Could not reach the assistant. Try again." }, 502);
  }
}
