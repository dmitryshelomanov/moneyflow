import OpenAI from "openai";
import { env } from "../../env.js";
import { getSettings } from "../settings.js";

const AI_TIMEOUT_MS = 30_000;

export function getAiModel() {
  return getSettings().aiModel || env.ROUTERAI_MODEL;
}

function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name =
    "name" in error ? String((error as { name?: unknown }).name) : "";
  if (name === "AbortError" || name === "TimeoutError") return true;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return /aborted|timeout|timed out/i.test(message);
}

function normalizeAiTransportError(error: unknown): never {
  if (isAbortLikeError(error)) {
    throw new Error("AI request timed out");
  }
  throw error;
}

export async function createJsonCompletion(input: {
  client: OpenAI;
  model: string;
  temperature: number;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
}) {
  return input.client.chat.completions
    .create(
      {
        model: input.model,
        temperature: input.temperature,
        messages: input.messages,
        response_format: { type: "json_object" },
      },
      { signal: AbortSignal.timeout(AI_TIMEOUT_MS) },
    )
    .catch(normalizeAiTransportError);
}

export function getClient() {
  if (!env.ROUTERAI_API_KEY) {
    throw new Error("ROUTERAI_API_KEY is not configured");
  }
  return new OpenAI({
    apiKey: env.ROUTERAI_API_KEY,
    baseURL: env.ROUTERAI_BASE_URL,
  });
}
