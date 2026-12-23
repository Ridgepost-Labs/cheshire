'use strict';
// Security-focused checks: markdown/XSS resistance, config normalisation, source hygiene.
// Run: node tests/test-security.js
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { normalize, defaults } = require('../src/config');

let fails = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + String(extra).slice(0, 200) : ''));
  if (!cond) fails++;
}

// ---------------------------------------------------------------- markdown renderer
const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'markdown.js'), 'utf8');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(code, ctx);
try {
  ctx.window.katex = require('katex');
} catch {
  /* katex optional for these checks */
}
const md = ctx.window.CheshireMD;

const raw1 = md.render('Hello <script>alert(1)</script> <img src=x onerror=alert(1)>');
check('raw HTML is escaped', !/<script|<img/i.test(raw1) && raw1.includes('&lt;script&gt;'));

const raw2 = md.render('[click me](javascript:alert(1))');
check('javascript: links are never rendered as anchors', !/<a\s/i.test(raw2));

const raw3 = md.render('[x](https://ok.example/"onmouseover="alert(1))');
const anchor3 = (raw3.match(/<a\s[^>]*>/) || [''])[0];
check(
  'quotes in link URLs stay inside the href attribute',
  anchor3 === '' || /^<a href="[^"<>]*" data-external="1" class="md-link">$/.test(anchor3),
  anchor3
);

const raw4 = md.render('[x](https://ok.example/a)');
check('https links still render', raw4.includes('href="https://ok.example/a"'));

const raw5 = md.render('$\\href{javascript:alert(1)}{x}$');
check('KaTeX trust mode is off (\\href javascript: blocked)', !/href\s*=\s*["']?javascript/i.test(raw5), raw5.slice(0, 120));

const raw6 = md.render('```js\n</code><script>alert(1)</script>\n```');
check('code block content is escaped', !raw6.includes('<script>') && raw6.includes('&lt;script&gt;'));

const raw7 = md.render('<a href="https://x" onmouseover="evil()">hi</a>');
check('raw HTML anchors are escaped', !/<a\s/i.test(raw7) && !/<[^>]+\sonmouseover=/i.test(raw7));

const raw8 = md.render('[x](https://ok.example/a) and ![i](javascript:alert(1))');
check('markdown images are not rendered', !/<img/i.test(raw8));

// ---------------------------------------------------------------- config normalisation
const d = defaults();
const c1 = normalize({ provider: { type: 'openai', openaiBaseUrl: 'file:///etc/passwd', ollamaUrl: 'javascript:alert(1)', anthropicBaseUrl: 'ftp://x', model: 'm' } });
check(
  'non-http(s) provider URLs fall back to defaults',
  c1.provider.openaiBaseUrl === d.provider.openaiBaseUrl && c1.provider.ollamaUrl === d.provider.ollamaUrl && c1.provider.anthropicBaseUrl === d.provider.anthropicBaseUrl
);
const c2 = normalize({ provider: { type: 'openai', openaiBaseUrl: 'https://api.example.com/v1/', ollamaUrl: 'http://192.168.1.5:11434' } });
check('valid http(s) URLs are kept (trailing slash trimmed)', c2.provider.openaiBaseUrl === 'https://api.example.com/v1' && c2.provider.ollamaUrl === 'http://192.168.1.5:11434');
const c3 = normalize({ provider: { type: 'evil', temperature: 99, maxTokens: 1e9 } });
check('provider type & numeric ranges are clamped', c3.provider.type === d.provider.type && c3.provider.temperature === 2 && c3.provider.maxTokens === 32000);
const c4 = normalize({ overlay: { alphaInteractive: 5, alphaClickThrough: -3, bounds: { x: 'a', y: 0, width: 1, height: 1 } } });
check('overlay alpha clamped, bad bounds dropped', c4.overlay.alphaInteractive === 1 && c4.overlay.alphaClickThrough === 0.1 && c4.overlay.bounds === null);
const c5 = normalize({ prompts: Array.from({ length: 60 }, (_, i) => ({ id: 'p' + i, name: 'x'.repeat(200), text: 'y'.repeat(99999) })) });
check('prompt count/size are capped', c5.prompts.length === 30 && c5.prompts[0].name.length === 60 && c5.prompts[0].text.length === 8000);
check('normalize does not mutate the defaults template', JSON.stringify(defaults()) === JSON.stringify(d));

// ---------------------------------------------------------------- source hygiene
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
check('IPC handlers are wrapped in the trusted-sender guard', mainSrc.includes('isTrustedSender(event)') && !/ipcMain\.handle\((?!channel)/.test(mainSrc));
check('no auto-updater / remote code loading in main process', !/autoUpdater|executeJavaScript|webview|eval\(/.test(mainSrc));
check('main process never spawns external commands', !/child_process|execSync|spawn\(/.test(mainSrc));
check('renderer CSP forbids objects, plugins and form posts', fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'overlay.html'), 'utf8').includes("object-src 'none'"));

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
