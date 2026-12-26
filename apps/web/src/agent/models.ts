import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import { AIMessage, type AIMessageChunk, type BaseMessage } from "@langchain/core/messages";
import type { Runnable } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";
import { agentEnv } from "@/config/env";
import type { ChatModel } from "./genie-graph";

// The model chain, in order of preference. A paid OpenRouter model named in OPENROUTER_MODEL (the live link's
// gpt-oss-120b) answers first with room to reason, so quality and speed do not depend on free-tier limits, and the free
// Groq models stand behind it. Without one, Groq's free models answer first (its limits are per model, so the second
// has its own quota) and the free OpenRouter router is the last resort. Every model in the chain supports tool calling.
const GROQ_MODELS = { primary: "openai/gpt-oss-120b", backup: "openai/gpt-oss-20b" } as const;

const settings = { temperature: 0.2, maxRetries: 1 };

// Waiting longer than this would push a turn past the serverless time limit; the user is asked to retry instead.
const MAX_RATE_LIMIT_WAIT_MS = 20_000;

type Model = Runnable<BaseLanguageModelInput, AIMessageChunk>;

export function createChatModel(tools: StructuredToolInterface[]): ChatModel {
  const { GROQ_API_KEY, OPENROUTER_API_KEY, OPENROUTER_MODEL } = agentEnv();
  // Groq's free tier counts reasoning tokens against a per-minute limit, so its models reason briefly.
  const groq = (model: string): Model =>
    new ChatGroq({ model, apiKey: GROQ_API_KEY, reasoningEffort: "low", maxTokens: 1024, ...settings }).bindTools(
      tools,
    );
  const isFree = OPENROUTER_MODEL === "openrouter/free" || OPENROUTER_MODEL.endsWith(":free");
  const openRouter = (): Model =>
    new ChatOpenAI({
      model: OPENROUTER_MODEL,
      apiKey: OPENROUTER_API_KEY,
      configuration: { baseURL: "https://openrouter.ai/api/v1" },
      // OpenRouter's own reasoning setting. A paid model reasons at medium effort for better instruction following;
      // free models reason at length by default and can spend the whole reply budget, so they are kept low.
      modelKwargs: { reasoning: { effort: isFree ? "low" : "medium" } },
      maxTokens: 4096,
      ...settings,
    }).bindTools(tools);

  let models: Model[];
  if (!OPENROUTER_API_KEY) {
    console.warn("OPENROUTER_API_KEY is not set: the model chain stops at the two Groq models.");
    models = [groq(GROQ_MODELS.primary), groq(GROQ_MODELS.backup)];
  } else if (isFree) {
    models = [groq(GROQ_MODELS.primary), groq(GROQ_MODELS.backup), openRouter()];
  } else {
    models = [openRouter(), groq(GROQ_MODELS.primary), groq(GROQ_MODELS.backup)];
  }
  const [primary, ...fallbacks] = models as [Model, ...Model[]];
  const chain = primary.withFallbacks({ fallbacks });

  return {
    async invoke(messages: BaseMessage[]) {
      const reply = await withRateLimitRetry(() => chain.invoke(messages));
      if (!isEmpty(reply)) return reply;
      // A reply with no text and no tool call (a model that ran out of room while reasoning) is asked for once more.
      console.warn("The model returned an empty reply; asking once more.");
      const again = await withRateLimitRetry(() => chain.invoke(messages));
      if (isEmpty(again)) throw new Error("The model returned an empty reply twice");
      return again;
    },
  };
}

// When every model is rate-limited, wait once for the window the provider names, then try again.
async function withRateLimitRetry(call: () => Promise<AIMessageChunk>): Promise<AIMessageChunk> {
  try {
    return await call();
  } catch (error) {
    const waitMs = rateLimitWaitMs(error);
    if (waitMs === null || waitMs > MAX_RATE_LIMIT_WAIT_MS) throw error;
    console.warn(`Every model is rate-limited; retrying in ${Math.ceil(waitMs / 1000)} s.`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return call();
  }
}

function isEmpty(reply: AIMessageChunk): boolean {
  if (AIMessage.isInstance(reply) && (reply.tool_calls?.length ?? 0) > 0) return false;
  const text =
    typeof reply.content === "string"
      ? reply.content
      : reply.content.map((part) => ("text" in part ? part.text : "")).join("");
  return text.trim() === "";
}

// How long a rate-limited provider asks us to wait, or null when the error is not a rate limit.
function rateLimitWaitMs(error: unknown): number | null {
  if (!isRateLimitError(error)) return null;
  const headers = (error as { headers?: Headers }).headers;
  const retryAfter = Number(headers?.get?.("retry-after"));
  return Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : MAX_RATE_LIMIT_WAIT_MS;
}

export function isRateLimitError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "status" in error && error.status === 429;
}
