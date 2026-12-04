import assert from "node:assert/strict";
import { GATEWAY_MODEL, HYDROGEN_MODEL } from '../../app/shared/models';

const url = process.env.KAJI_GATEWAY_URL ?? "https://kaji-gateway.relanta.workers.dev/v1";
const token = process.env.KAJI_GATEWAY_TOKEN;
if (!token) throw new Error("Set runtime KAJI_GATEWAY_TOKEN");
const hydrogen = process.argv.includes('--hydrogen');
const model = hydrogen ? HYDROGEN_MODEL : GATEWAY_MODEL;
const marker = hydrogen ? 'KAJI_HYDROGEN_OK' : 'KAJI_OK';
const request = (body: unknown, authorization = `Bearer ${token}`) => fetch(`${url}/chat/completions`, {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body),
  signal: AbortSignal.timeout(65000), redirect: 'error',
});
const body = { model: model.id, messages: [{ role: "user", content: `Reply with exactly ${marker}.` }], max_tokens: 512, reasoning_effort: hydrogen ? 'high' : 'low' };
assert.equal((await request(body, "")).status, 401);
assert.equal((await request(body, `Bearer ${"x".repeat(64)}`)).status, 401);
assert.equal((await request({ ...body, model: "not-allowed" })).status, 400);
assert.equal((await request({ ...body, max_tokens: 99999 })).status, 400);
for (const stream of hydrogen ? [undefined, false, true] : [false, true]) {
  const response = await request({ ...body, stream });
  assert.equal(response.status, 200, `${model.label}, streaming=${stream}`);
  const text = await response.text();
  if (stream) {
    const choices = text.split(/\r?\n/).filter(line => /^data:\s*\{/.test(line))
      .flatMap(line => JSON.parse(line.slice(5).trim()).choices ?? []);
    assert.equal(choices.map(choice => choice.delta?.content ?? '').join('').trim(), marker);
    assert.ok(choices.some(choice => choice.finish_reason === 'stop'));
  } else {
    const result = JSON.parse(text);
    assert.equal(result.choices[0].message.content.trim(), marker);
    assert.equal(result.choices[0].finish_reason, 'stop');
    if (hydrogen) assert.equal(result.model, 'gemini-4-hydrogen');
  }
}
console.log(`PASS ${model.label} JSON and SSE returned ${marker} with finish_reason stop. Auth, allowlist and output limit checks passed.`);
