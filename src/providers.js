'use strict';
// Streaming chat providers: Ollama (local or home server), any OpenAI-compatible endpoint, Anthropic.
// Each function takes (provider, system, history, onDelta, signal) and resolves to the full reply text.
// history: [{ role: 'user' | 'assistant', text: string, images?: string[] (base64 png) }]

const trimBase = (u) => String(u || '').trim().replace(/\/+$/, '');

async function errorFromResponse(res) {
  let detail = '';
  try {
    const t = await res.text();
    try {
      const j = JSON.parse(t);
      detail = j.error?.message || j.error || j.message || t;
    } catch {
      detail = t;
    }
  } catch {
    /* ignore */
  }
  detail = String(detail || '').slice(0, 500);
  const hint =
    res.status === 401 || res.status === 403
      ? ' (check your API key)'
      : res.status === 404
        ? ' (check the base URL and model name)'
        : '';
  return new Error(`HTTP ${res.status}${hint}${detail ? ' — ' + detail : ''}`);
}

async function consumeLines(res, onLine) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '').trim();
      buf = buf.slice(idx + 1);
      if (line) await onLine(line);
    }
  }
  buf += decoder.decode();
  if (buf.trim()) await onLine(buf.trim());
}

async function consumeSSE(res, onData) {
  await consumeLines(res, async (line) => {
    if (!line.startsWith('data:')) return; // ignore `event:` / comments / pings
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    await onData(data);
  });
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === 'string' ? p : p?.text || p?.content || ''))
      .filter(Boolean)
      .join('');
  }
  return '';
}

// ---------------------------------------------------------------- Ollama
async function streamOllama(p, system, history, onDelta, signal) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  for (const m of history) {
    if (m.role === 'assistant') {
      messages.push({ role: 'assistant', content: m.text || '' });
    } else {
      const msg = { role: 'user', content: m.text || '' };
      if (m.images && m.images.length) msg.images = m.images;
      messages.push(msg);
    }
  }
  const body = {
    model: p.model,
    stream: true,
    messages,
    options: { temperature: typeof p.temperature === 'number' ? p.temperature : 0.3 }
  };
  let res;
  try {
    res = await fetch(trimBase(p.ollamaUrl) + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const e = new Error(`Could not reach Ollama at ${trimBase(p.ollamaUrl)} — is it running? (${err.cause?.code || err.message})`);
    throw e;
  }
  if (!res.ok) {
    let bodyText = '';
    try {
      bodyText = await res.text();
    } catch {
      /* ignore */
    }
    if (/multimodal|does not support images|vision|invalid image/i.test(bodyText)) {
      throw new Error(`Model "${p.model}" can't read screenshots (no vision support). Pick a vision model in Settings — e.g. qwen2.5vl:3b, gemma3:4b or moondream.`);
    }
    let detail = bodyText;
    try {
      const j = JSON.parse(bodyText);
      detail = j.error?.message || j.error || bodyText;
    } catch {
      /* not json */
    }
    throw new Error(`HTTP ${res.status}${detail ? ' — ' + String(detail).slice(0, 400) : ''}`);
  }
  let full = '';
  await consumeLines(res, async (line) => {
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      return;
    }
    if (j.error) {
      const msg = String(j.error);
      if (/does not support images|invalid image|multimodal|vision/i.test(msg)) {
        throw new Error(`Model "${p.model}" can't read images. Pick a vision model (e.g. qwen2.5vl:3b, gemma3:4b, moondream) in Settings. (${msg})`);
      }
      if (/not found/i.test(msg)) {
        throw new Error(`Model "${p.model}" is not installed. Run: ollama pull ${p.model}`);
      }
      throw new Error(msg);
    }
    const t = j.message?.content;
    if (t) {
      full += t;
      onDelta(t);
    }
  });
  return full;
}

// ------------------------------------------------- OpenAI-compatible (/v1)
async function streamOpenAI(p, system, history, onDelta, signal) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  for (const m of history) {
    if (m.role === 'assistant') {
      messages.push({ role: 'assistant', content: m.text || '' });
    } else if (m.images && m.images.length) {
      messages.push({
        role: 'user',
        content: [
          ...m.images.map((img) => ({ type: 'image_url', image_url: { url: 'data:image/png;base64,' + img } })),
          { type: 'text', text: m.text || 'Describe this.' }
        ]
      });
    } else {
      messages.push({ role: 'user', content: m.text || '' });
    }
  }
  const body = { model: p.model, stream: true, messages };
  if (typeof p.temperature === 'number') body.temperature = p.temperature;
  if (p.maxTokens) body.max_tokens = p.maxTokens;
  const headers = { 'Content-Type': 'application/json' };
  if (p.openaiApiKey) headers.Authorization = 'Bearer ' + p.openaiApiKey;
  let res;
  try {
    res = await fetch(trimBase(p.openaiBaseUrl) + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error(`Could not reach ${trimBase(p.openaiBaseUrl)} (${err.cause?.code || err.message})`);
  }
  if (!res.ok) throw await errorFromResponse(res);
  let full = '';
  await consumeSSE(res, async (data) => {
    let j;
    try {
      j = JSON.parse(data);
    } catch {
      return;
    }
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    const d = j.choices?.[0]?.delta || {};
    const t = textOf(d.content);
    if (t) {
      full += t;
      onDelta(t);
    }
  });
  return full;
}

// ---------------------------------------------------------------- Anthropic
async function streamAnthropic(p, system, history, onDelta, signal) {
  // Anthropic needs user/assistant alternation; merge consecutive same-role turns.
  const messages = [];
  for (const m of history) {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const blocks = [];
    if (role === 'user' && m.images && m.images.length) {
      for (const img of m.images) {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: img } });
      }
    }
    blocks.push({ type: 'text', text: m.text || ' ' });
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else messages.push({ role, content: blocks });
  }
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    messages.push({ role: 'user', content: [{ type: 'text', text: 'Describe the current screen.' }] });
  }
  const body = {
    model: p.model,
    max_tokens: p.maxTokens || 1500,
    stream: true,
    messages
  };
  if (system) body.system = system;
  if (typeof p.temperature === 'number') body.temperature = p.temperature;
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': p.anthropicApiKey || '',
    'anthropic-version': '2023-06-01'
  };
  let res;
  try {
    res = await fetch(trimBase(p.anthropicBaseUrl) + '/v1/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error(`Could not reach ${trimBase(p.anthropicBaseUrl)} (${err.cause?.code || err.message})`);
  }
  if (!res.ok) throw await errorFromResponse(res);
  let full = '';
  await consumeSSE(res, async (data) => {
    let j;
    try {
      j = JSON.parse(data);
    } catch {
      return;
    }
    if (j.type === 'error') throw new Error(j.error?.message || 'Anthropic stream error');
    if (j.type === 'content_block_delta') {
      const t = j.delta?.text || '';
      if (t) {
        full += t;
        onDelta(t);
      }
    }
  });
  return full;
}

// ---------------------------------------------------------------- Unified
async function streamChat({ provider, system, history, onDelta, signal }) {
  if (!provider || !provider.model) throw new Error('No model configured. Open Settings and choose a model.');
  if (provider.type === 'openai') return streamOpenAI(provider, system, history, onDelta, signal);
  if (provider.type === 'anthropic') return streamAnthropic(provider, system, history, onDelta, signal);
  return streamOllama(provider, system, history, onDelta, signal);
}

async function ollamaCapabilities(url, name) {
  try {
    const res = await fetch(trimBase(url) + '/api/show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: name }),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return null;
    const j = await res.json();
    return Array.isArray(j.capabilities) ? j.capabilities : null;
  } catch {
    return null;
  }
}

async function listOllamaModels(url) {
  const res = await fetch(trimBase(url) + '/api/tags', { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw await errorFromResponse(res);
  const j = await res.json();
  const models = (j.models || []).map((m) => ({ name: m.name, size: m.size, family: m.details?.family || '' }));
  // Ask Ollama which models actually accept images, so the picker can flag text-only ones.
  await Promise.all(
    models.slice(0, 24).map(async (m) => {
      const caps = await ollamaCapabilities(url, m.name);
      m.capabilities = caps;
      m.vision = caps ? caps.includes('vision') : null;
    })
  );
  return models;
}

async function testProvider(provider) {
  const started = Date.now();
  try {
    let text = '';
    await streamChat({
      provider,
      system: 'You are a connectivity test. Reply with the single word OK.',
      history: [{ role: 'user', text: 'Say OK.' }],
      onDelta: (t) => {
        text += t;
      },
      signal: AbortSignal.timeout(60000)
    });
    return { ok: true, ms: Date.now() - started, reply: text.trim().slice(0, 200) };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

module.exports = { streamChat, listOllamaModels, testProvider };
