import { HYDROGEN_MODEL, type GatewayModelId } from '../../app/shared/models';

export interface ChatProviderEnv {
  BAI_API_KEY?: string;
  NINE_ROUTER_BASE_URL?: string;
  NINE_ROUTER_API_KEY?: string;
}

export function chatProvider(model: GatewayModelId, env: ChatProviderEnv) {
  if (model !== HYDROGEN_MODEL.id) {
    return env.BAI_API_KEY ? { endpoint: 'https://api.b.ai/v1/chat/completions', apiKey: env.BAI_API_KEY } : undefined;
  }
  const base = URL.parse(env.NINE_ROUTER_BASE_URL ?? '');
  if (!env.NINE_ROUTER_API_KEY || base?.protocol !== 'https:' || base.username || base.password
    || base.search || base.hash || base.pathname.replace(/\/$/, '') !== '/v1') return;
  return { endpoint: `${base.origin}/v1/chat/completions`, apiKey: env.NINE_ROUTER_API_KEY };
}
