import {
  RecipeError,
  validateRequest,
  validateRecipe,
  recipeSchema,
  buildMessages,
  DEFAULT_CF_MODEL,
  DEFAULT_HF_MODEL,
  PROMPT_VERSION,
  IDEAS_PROMPT_VERSION,
  validateIdeasRequest,
} from "./contract.js";

import { translateError } from "../shared/translations.js";

import { ideasSchema, buildIdeasMessages, validateIdeas } from "./ideas.js";
import {
  NO_VEGETARIAN_OFFERS,
  VEGETARIAN_CONFLICT,
  vegetarianConflict,
} from "./ingredients.js";

async function readJson(request, maxBody = 12000) {
  const mediaType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    .trim();
  if (mediaType?.toLowerCase() !== "application/json")
    throw new RecipeError("Send JSON.", 415);
  if (Number(request.headers.get("Content-Length")) > maxBody)
    throw new RecipeError("Forespørgslen er for stor.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RecipeError("Forespørgslen er tom.");
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBody) {
        await reader.cancel();
        throw new RecipeError("Forespørgslen er for stor.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new RecipeError("Ugyldig JSON.");
  }
}

export const generateRecipe = (input, env, fetcher = fetch) =>
  generate(input, env, fetcher, "recipe");
export async function generateIdeas(input, env, fetcher = fetch) {
  if (input.vegetarian) {
    const products = input.products.filter(
      (product) => !vegetarianConflict(product),
    );
    if (!products.length)
      return {
        status: "cannot_create",
        reason: translateError(NO_VEGETARIAN_OFFERS, input.language),
        ideas: [],
        language: input.language || "da",
        promptVersion: IDEAS_PROMPT_VERSION,
        generatedAt: new Date().toISOString(),
        provider: null,
        model: null,
        usage: null,
      };
    return generate({ ...input, products }, env, fetcher, "ideas");
  }
  return generate(input, env, fetcher, "ideas");
}

async function generate(input, env, fetcher, kind) {
  const provider = env.RECIPE_PROVIDER || "cloudflare";
  const messages =
      kind === "ideas" ? buildIdeasMessages(input) : buildMessages(input),
    schema = kind === "ideas" ? ideasSchema(input) : recipeSchema(input),
    maxTokens = kind === "ideas" ? 1600 : 2400;
  let output, model, usage;
  if (provider === "huggingface") {
    if (!env.HF_TOKEN)
      throw new RecipeError("Opskriftsmodellen er ikke tilsluttet endnu.", 503);
    model = env.HF_MODEL || DEFAULT_HF_MODEL;
    const response = await fetcher(
      "https://router.huggingface.co/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.HF_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxTokens,
          temperature: 0.7,
          top_p: 0.8,
          response_format: {
            type: "json_schema",
            json_schema: { name: kind, strict: true, schema },
          },
        }),
        signal: AbortSignal.timeout(55000),
      },
    );
    if (!response.ok)
      throw new RecipeError(
        response.status === 402
          ? "Opskriftsmodellens kredit er brugt op. Prøv igen senere."
          : "Opskriftsmodellen er midlertidigt utilgængelig.",
        response.status === 429 ? 429 : 503,
        response.status === 429
          ? response.headers.get("Retry-After") || 60
          : null,
      );
    const data = await response.json();
    output = data.choices?.[0]?.message?.content;
    usage = data.usage;
  } else if (provider === "cloudflare") {
    if (!env.AI)
      throw new RecipeError("Opskriftsmodellen er ikke tilsluttet endnu.", 503);
    model = env.CF_MODEL || DEFAULT_CF_MODEL;
    let response;
    try {
      response = await env.AI.run(model, {
        messages,
        max_completion_tokens: maxTokens,
        temperature: 0.7,
        top_p: 0.8,
        chat_template_kwargs: { enable_thinking: false },
        response_format: {
          type: "json_schema",
          json_schema: { name: kind, strict: true, schema },
        },
      });
    } catch (error) {
      // Documented Workers AI codes; never expose the provider's upgrade prompts.
      const code =
        Number(error?.code) ||
        Number(String(error?.message).match(/\b(3036|3040|5035)\b/)?.[1]);
      if (code === 3036) {
        const retryAfter = Math.ceil(
          (86400000 - (Date.now() % 86400000)) / 1000,
        );
        throw new RecipeError(
          "Dagens gratis opskriftskvote er brugt op. Prøv igen senere.",
          429,
          retryAfter,
        );
      }
      if (code === 3040)
        throw new RecipeError(
          "Modellen er optaget. Prøv igen om et minut.",
          429,
          60,
        );
      if (code === 5035)
        throw new RecipeError(
          "Denne model er ikke tilgængelig på projektets gratis plan.",
          503,
        );
      throw error;
    }
    // Workers AI models can return either the native or OpenAI-compatible shape.
    output = response.response ?? response.choices?.[0]?.message?.content;
    usage = response.usage;
  } else throw new RecipeError("Ukendt modeludbyder.", 503);
  const recipe =
    kind === "ideas"
      ? validateIdeas(output, input)
      : validateRecipe(output, input);
  return {
    ...recipe,
    language: input.language || "da",
    model,
    provider,
    generatedAt: new Date().toISOString(),
    promptVersion: kind === "ideas" ? IDEAS_PROMPT_VERSION : PROMPT_VERSION,
    usage: usage && {
      promptTokens: Number.isSafeInteger(usage.prompt_tokens)
        ? usage.prompt_tokens
        : null,
      completionTokens: Number.isSafeInteger(usage.completion_tokens)
        ? usage.completion_tokens
        : null,
    },
  };
}

export default {
  async fetch(request, env) {
    let language = /^en(?:-|,|;|$)/i.test(
      request.headers.get("Accept-Language") || "",
    )
      ? "en"
      : "da";
    const origin = request.headers.get("Origin");
    const allowed = (env.ALLOWED_ORIGINS || "https://huayuansong.github.io")
      .split(",")
      .map((s) => s.trim());
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Origin",
      "X-Content-Type-Options": "nosniff",
    };
    if (origin && allowed.includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Expose-Headers"] = "Retry-After";
    }
    const json = (data, status = 200) =>
      Response.json(
        data.error
          ? { ...data, error: translateError(data.error, language) }
          : data,
        { status, headers },
      );
    const path = new URL(request.url).pathname;
    if (path === "/health" && request.method === "GET")
      return json({
        configured:
          env.RECIPE_PROVIDER === "huggingface"
            ? Boolean(env.HF_TOKEN)
            : Boolean(env.AI),
        provider: env.RECIPE_PROVIDER || "cloudflare",
      });
    if (!origin || !allowed.includes(origin))
      return json({ error: "Denne oprindelse har ikke adgang." }, 403);
    if (!["/recipe", "/ideas"].includes(path))
      return json({ error: "Ukendt endpoint." }, 404);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Accept-Language",
          "Access-Control-Max-Age": "600",
        },
      });
    if (request.method !== "POST") return json({ error: "Brug POST." }, 405);
    const isIdeas = path === "/ideas";
    let stage = "request";
    try {
      const raw = await readJson(request, isIdeas ? 64000 : 12000);
      if (raw?.language === "en" || raw?.language === "da")
        language = raw.language;
      const input = isIdeas ? validateIdeasRequest(raw) : validateRequest(raw);
      if (
        !isIdeas &&
        input.vegetarian &&
        input.products.some(vegetarianConflict)
      )
        throw new RecipeError(VEGETARIAN_CONFLICT);
      // These are approximate per-location burst limits, not a global budget.
      // Workers Free's provider quota is the hard, non-billable daily ceiling.
      if (env.RATE_LIMITER) {
        stage = "rate_limit";
        const ip = request.headers.get("CF-Connecting-IP") || "local";
        const result = await env.RATE_LIMITER.limit({ key: `recipe:${ip}` });
        if (!result.success) {
          headers["Retry-After"] = "60";
          return json(
            {
              error:
                "Du har lavet flere opskrifter på kort tid. Prøv igen om et minut.",
            },
            429,
          );
        }
      }
      stage = "provider";
      const result = await (isIdeas ? generateIdeas : generateRecipe)(
        input,
        env,
      );
      console.log(
        JSON.stringify({
          event: isIdeas ? "ideas_generated" : "recipe_generated",
          provider: result.provider,
          model: result.model,
          status: result.status,
          usage: result.usage,
        }),
      );
      return json(result);
    } catch (e) {
      const status = e instanceof RecipeError ? e.status : 503;
      if (status >= 500 || status === 429)
        console.warn(
          JSON.stringify({
            event: "generation_failed",
            route: path,
            stage: status === 502 ? "model_output" : stage,
            status,
          }),
        );
      if (e instanceof RecipeError) {
        if (e.retryAfter) headers["Retry-After"] = String(e.retryAfter);
        return json({ error: e.message }, e.status);
      }
      // Never disclose model-provider responses, tokens or internal exception text.
      return json(
        { error: "Opskriften kunne ikke laves lige nu. Prøv igen om lidt." },
        503,
      );
    }
  },
};
