const Anthropic = require('@anthropic-ai/sdk');

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
let client;

// Returns parsed JSON from the model, or null if AI is off or the reply is not JSON.
async function askJson(system, prompt, maxTokens = 2000) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  client = client || new Anthropic();
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: prompt }],
  });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  } catch {
    return null;
  }
}

module.exports = { askJson };
