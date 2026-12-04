export const GATEWAY_MODEL = { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' } as const;
export const HYDROGEN_MODEL = { id: 'ag/gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' } as const;
export const GATEWAY_MODELS = [GATEWAY_MODEL, HYDROGEN_MODEL] as const;
export type GatewayModelId = typeof GATEWAY_MODELS[number]['id'];

export function resolveGatewayModel(id: unknown) {
  if (id === 'ag/gemini-3.8-flash-medium' || id === 'ag/gemini-3.8-flash-high') return HYDROGEN_MODEL;
  return GATEWAY_MODELS.find(model => model.id === id);
}
