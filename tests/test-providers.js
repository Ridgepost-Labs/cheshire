// Offline checks for the three provider streaming paths + live Ollama check.
// Run: node scripts/test-providers.js
'use strict';
const http = require('node:http');
const { streamChat, listOllamaModels, testProvider } = require('../src/providers');

function mockServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const j = body ? JSON.parse(body) : {};
        res.setHeader('Content-Type', 'text/event-stream');
        if (req.url === '/v1/chat/completions') {
          const hasImage = (j.messages || []).some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url' && p.image_url.url.startsWith('data:image/png;base64,')));
          const auth = req.headers.authorization === 'Bearer test-key';
          const modelOk = j.model === 'test-model';
          const stream = j.stream === true;
          if (!hasImage || !auth || !modelOk || !stream) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: { message: `bad request hasImage=${hasImage} auth=${auth} model=${modelOk} stream=${stream}` } }));
            return;
          }
          res.write('data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n');
          res.write('data: {"choices":[{"delta":{"content":"The answer is "}}]}\n\n');
          res.write('data: {"choices":[{"delta":{"content":"**B**."}}]}\n\n');
          res.write('data: [DONE]\n\n');
          res.end();
        } else if (req.url === '/v1/messages') {
          const hasImage = (j.messages || []).some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image' && p.source.type === 'base64'));
          const ok = hasImage && req.headers['x-api-key'] === 'ant-key' && req.headers['anthropic-version'] && j.max_tokens && j.stream === true && typeof j.system === 'string';
          if (!ok) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: { message: 'bad anthropic request' } }));
            return;
          }
          res.write('event: message_start\ndata: {"type":"message_start"}\n\n');
          res.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude "}}\n\n');
          res.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"says hi"}}\n\n');
          res.write('event: message_stop\ndata: {"type":"message_stop"}\n\n');
          res.end();
        } else {
          res.statusCode = 404;
          res.end('nope');
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  const server = await mockServer();
  const port = server.address().port;
  const history = [{ role: 'user', text: 'What is the answer?', images: ['iVBORw0KGgo='] }];
  let fails = 0;
  const check = (name, cond, extra = '') => {
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : ''));
    if (!cond) fails++;
  };

  // OpenAI-compatible
  let out = '';
  try {
    const full = await streamChat({
      provider: { type: 'openai', openaiBaseUrl: `http://127.0.0.1:${port}/v1`, openaiApiKey: 'test-key', model: 'test-model', temperature: 0.3, maxTokens: 256 },
      system: 'sys',
      history,
      onDelta: (t) => (out += t),
      signal: AbortSignal.timeout(5000)
    });
    check('OpenAI-compatible streaming', full === 'The answer is **B**.' && out === full, JSON.stringify(full));
  } catch (e) {
    check('OpenAI-compatible streaming', false, e.message);
  }

  // Anthropic
  out = '';
  try {
    const full = await streamChat({
      provider: { type: 'anthropic', anthropicBaseUrl: 'http://127.0.0.1:' + port, anthropicApiKey: 'ant-key', model: 'test-claude', temperature: 0.3, maxTokens: 256 },
      system: 'sys',
      history,
      onDelta: (t) => (out += t),
      signal: AbortSignal.timeout(5000)
    });
    check('Anthropic streaming', full === 'Claude says hi' && out === full, JSON.stringify(full));
  } catch (e) {
    check('Anthropic streaming', false, e.message);
  }

  // Abort mid-stream isn't easy to mock here; covered by abort signal pass-through.

  // OpenAI error path
  try {
    await streamChat({
      provider: { type: 'openai', openaiBaseUrl: `http://127.0.0.1:${port}/v1`, openaiApiKey: 'wrong', model: 'test-model' },
      system: 's',
      history,
      onDelta: () => {},
      signal: AbortSignal.timeout(5000)
    });
    check('OpenAI error surfaces', false, 'no error thrown');
  } catch (e) {
    check('OpenAI error surfaces', /400/.test(e.message), e.message);
  }

  server.close();

  // Live Ollama (optional — skipped if not running)
  try {
    const models = await listOllamaModels('http://127.0.0.1:11434');
    console.log('INFO ollama models:', models.map((m) => m.name).join(', ') || '(none)');
    const p = { type: 'ollama', ollamaUrl: 'http://127.0.0.1:11434', model: 'moondream', temperature: 0.3, maxTokens: 256 };
    const r = await testProvider(p);
    check('Ollama live test (moondream)', r.ok, r.ok ? `${r.ms}ms “${r.reply}”` : r.error);
  } catch (e) {
    console.log('SKIP live Ollama check:', e.message);
  }

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
