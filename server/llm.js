// DeepSeek chat completions, JSON mode. The key stays on the server.
export function createLlm({ key = process.env.DEEPSEEK_API_KEY, model = process.env.DEEPSEEK_MODEL || 'deepseek-chat' } = {}) {
  async function chat(messages, { json = false, temperature = 0.9, max_tokens = 800, timeoutMs = 60000 } = {}) {
    if (!key) throw new Error('DEEPSEEK_API_KEY missing');
    const body = { model, messages, temperature: Math.min(Math.max(Number(temperature) || 0.9, 0), 1.5), max_tokens: Math.min(Number(max_tokens) || 800, 6500) };
    if (json) body.response_format = { type: 'json_object' };
    const r = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data?.error?.message || `llm upstream ${r.status}`);
    return data.choices?.[0]?.message?.content ?? '';
  }
  async function chatJson(messages, opts = {}) {
    const raw = await chat(messages, { ...opts, json: true });
    try { return JSON.parse(raw); } catch {
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) return JSON.parse(m[0]);
      throw new Error('Bad JSON from model');
    }
  }
  return { chat, chatJson, model, ready: !!key };
}
