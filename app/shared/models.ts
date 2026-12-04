export const GATEWAY_MODEL = { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' } as const;
export const GATEWAY_MODELS = [GATEWAY_MODEL] as const;
export type GatewayModelId = typeof GATEWAY_MODELS[number]['id'];
