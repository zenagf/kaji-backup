import { createAssistantMessageEventStream, type Model } from "@earendil-works/pi-ai";
import type { StreamFn } from "@earendil-works/pi-agent-core";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { GATEWAY_MODEL, GATEWAY_MODELS, HYDROGEN_MODEL, type GatewayModelId } from '../shared/models';

export const GATEWAY_URL = "https://kaji-gateway.relanta.workers.dev/v1";
export function gatewayProvider(token: string, baseUrl = GATEWAY_URL, selectedModel: GatewayModelId = GATEWAY_MODEL.id) {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new Error("Set a valid runtime KAJI_GATEWAY_TOKEN");
  const url = new URL(baseUrl);
  const selected = GATEWAY_MODELS.find(model => model.id === selectedModel);
  if (!selected) throw new Error('Selected model is not enabled');
  const hydrogen = selected.id === HYDROGEN_MODEL.id;
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) || url.username || url.password || url.search || url.hash || url.pathname.replace(/\/$/, "") !== "/v1") throw new Error("Gateway URL must be HTTPS with path /v1");
  const model: Model<"openai-completions"> = {
    id: selected.id, name: `${selected.label} via Kaji`, api: "openai-completions", provider: "kaji-gateway",
    baseUrl: baseUrl.replace(/\/$/, ""), reasoning: true, thinkingLevelMap: { off: hydrogen ? "high" : "low" }, input: ["text", "image"],
    contextWindow: 65536, maxTokens: 4096,
    cost: hydrogen ? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
      : { input: 0.30, output: 1.20, cacheRead: 0.006, cacheWrite: 0.30 },
    compat: { supportsStore: false, supportsDeveloperRole: false, supportsUsageInStreaming: true, supportsReasoningEffort: true, supportsStrictMode: true, maxTokensField: "max_tokens", thinkingFormat: "openai" },
  };
  const streamFn: StreamFn = (_selected, context, options) => streamSimple(model, context, { ...options, apiKey: token, maxTokens: 4096, maxRetries: 0, timeoutMs: 60000, cacheRetention: "none" });
  return { model, streamFn };
}

export function desktopGatewayProvider(token: string, baseUrl = GATEWAY_URL, selectedModel: GatewayModelId = GATEWAY_MODEL.id, visionModel = selectedModel) {
  const reasoning = gatewayProvider(token, baseUrl, selectedModel);
  const vision = visionModel === selectedModel ? reasoning : gatewayProvider(token, baseUrl, visionModel);
  let refreshedSession = false;
  const streamFn: StreamFn = (_model, context, options) => {
    const hasImage = context.messages.some(message => Array.isArray(message.content) && message.content.some(part => part.type === 'image'));
    const provider = hasImage ? vision : reasoning;
    const output = createAssistantMessageEventStream();
    void (async () => {
      for (;;) {
        const stream = await provider.streamFn(provider.model, context, options);
        let responseStarted = false;
        let retrySession = false;
        for await (const event of stream) {
          if (!responseStarted && event.type === 'error' && event.reason === 'error' && !options?.signal?.aborted
            && !refreshedSession && /^401\b/.test(event.error.errorMessage ?? '') && /^kd_[a-f0-9]{64}$/.test(token)) {
            refreshedSession = true;
            retrySession = await reconnectDevice(provider.model.baseUrl, token, options?.signal);
            if (retrySession) break;
          }
          responseStarted = true;
          output.push(event);
        }
        if (retrySession) continue;
        output.end(await stream.result());
        return;
      }
    })().catch(() => {
      const { api, id: model, provider: name } = provider.model;
      output.push({ type: 'error', reason: 'error', error: { role: 'assistant', content: [], api, model, provider: name,
        stopReason: 'error', errorMessage: '503: AI response stream unavailable', timestamp: Date.now(),
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } });
    });
    return output;
  };
  return { model: reasoning.model, streamFn };
}

async function reconnectDevice(baseUrl: string, token: string, signal?: AbortSignal): Promise<boolean> {
  const timeout = AbortSignal.timeout(10_000);
  const options: RequestInit = {
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  };
  try {
    const session = await fetch(`${baseUrl}/devices/session`, options);
    if (session.ok) return (await session.json()).connected === true;
    if (session.status !== 401) return false;
    const enrollment = await fetch(`${baseUrl}/devices/enroll`, { ...options, method: 'POST' });
    return enrollment.ok && (await enrollment.json()).connected === true;
  } catch {
    return false;
  }
}
