'use strict';
const fs = require('node:fs');
const path = require('node:path');

const isWin = process.platform === 'win32';

function defaultPrompts() {
  return [
    {
      id: 'answer',
      name: 'Answer',
      hotkey: 'Control+Shift+S',
      text: 'Answer the question on the screen. If it is multiple choice, state the correct option letter and its text first, then add a brief explanation. Be concise and accurate.'
    },
    {
      id: 'explain',
      name: 'Explain',
      hotkey: '',
      text: 'Explain what is on the screen clearly and concisely, like a good tutor.'
    },
    {
      id: 'summarize',
      name: 'Summarize',
      hotkey: '',
      text: 'Summarize the content on screen into a few key bullet points.'
    },
    {
      id: 'fixcode',
      name: 'Fix code',
      hotkey: '',
      text: 'Find the bug or error in the code or message on screen. Give me the corrected code and a short explanation of what was wrong.'
    },
    {
      id: 'write',
      name: 'Write',
      hotkey: '',
      text: 'Write a polished, well-structured response to the task shown on screen. Match the requested format, length and tone.'
    },
    {
      id: 'translate',
      name: 'Translate',
      hotkey: '',
      text: 'Translate the text on screen into clear English. Then list any notable vocabulary.'
    }
  ];
}

function defaults() {
  return {
    version: 1,
    provider: {
      type: 'ollama', // ollama | openai | anthropic
      ollamaUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5vl:3b',
      openaiBaseUrl: 'https://api.openai.com/v1',
      openaiApiKey: '',
      anthropicBaseUrl: 'https://api.anthropic.com',
      anthropicApiKey: '',
      temperature: 0.3,
      maxTokens: 1500
    },
    prompts: defaultPrompts(),
    hotkeys: {
      toggleVisibility: 'Control+Shift+H',
      toggleClickThrough: 'Control+Alt+X',
      resetChat: 'Control+Shift+R',
      scrollUp: isWin ? 'Control+Shift+A' : 'Control+Shift+Up',
      scrollDown: isWin ? 'Control+Shift+Z' : 'Control+Shift+Down',
      moveUp: isWin ? 'Control+Shift+Up' : 'Alt+Shift+Up',
      moveDown: isWin ? 'Control+Shift+Down' : 'Alt+Shift+Down',
      moveLeft: isWin ? 'Control+Shift+Left' : 'Alt+Shift+Left',
      moveRight: isWin ? 'Control+Shift+Right' : 'Alt+Shift+Right'
    },
    overlay: {
      alphaInteractive: 0.95,
      alphaClickThrough: 0.65,
      bounds: null // {x, y, width, height}
    },
    customInstructions: '',
    responseLanguage: 'auto', // auto | language name
    historyLimit: 14
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const str = (v, d = '') => (typeof v === 'string' ? v : d);

// Only plain http(s) URLs are accepted for provider endpoints; anything else falls back to the default.
function httpUrl(v, fallback) {
  const s = (str(v, fallback).trim() || fallback).replace(/\/+$/, '');
  try {
    const u = new URL(s);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) return s;
  } catch {
    /* invalid */
  }
  return fallback;
}

function normalize(input) {
  const d = defaults();
  const raw = input && typeof input === 'object' ? input : {};
  const out = { ...d };

  const p = raw.provider && typeof raw.provider === 'object' ? raw.provider : {};
  out.provider = {
    type: ['ollama', 'openai', 'anthropic'].includes(p.type) ? p.type : d.provider.type,
    ollamaUrl: httpUrl(p.ollamaUrl, d.provider.ollamaUrl),
    model: str(p.model, d.provider.model).trim().slice(0, 200),
    openaiBaseUrl: httpUrl(p.openaiBaseUrl, d.provider.openaiBaseUrl),
    openaiApiKey: str(p.openaiApiKey, '').trim().slice(0, 500),
    anthropicBaseUrl: httpUrl(p.anthropicBaseUrl, d.provider.anthropicBaseUrl),
    anthropicApiKey: str(p.anthropicApiKey, '').trim().slice(0, 500),
    temperature: Number.isFinite(Number(p.temperature)) ? clamp(Number(p.temperature), 0, 2) : d.provider.temperature,
    maxTokens: Number.isFinite(Number(p.maxTokens)) ? clamp(Math.round(Number(p.maxTokens)), 64, 32000) : d.provider.maxTokens
  };

  out.prompts = Array.isArray(raw.prompts)
    ? raw.prompts
        .filter((x) => x && typeof x === 'object')
        .slice(0, 30)
        .map((x, i) => ({
          id: str(x.id, '').trim().slice(0, 60) || `prompt-${i}-${Math.random().toString(36).slice(2, 8)}`,
          name: (str(x.name, '').trim() || 'Prompt').slice(0, 60),
          hotkey: str(x.hotkey, '').trim().slice(0, 80),
          text: str(x.text, '').slice(0, 8000)
        }))
    : d.prompts;

  const hk = raw.hotkeys && typeof raw.hotkeys === 'object' ? raw.hotkeys : {};
  out.hotkeys = {};
  for (const k of Object.keys(d.hotkeys)) out.hotkeys[k] = str(hk[k], d.hotkeys[k]).trim();

  const ov = raw.overlay && typeof raw.overlay === 'object' ? raw.overlay : {};
  let bounds = null;
  if (ov.bounds && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(Number(ov.bounds[k])))) {
    bounds = {
      x: Math.round(Number(ov.bounds.x)),
      y: Math.round(Number(ov.bounds.y)),
      width: clamp(Math.round(Number(ov.bounds.width)), 380, 4000),
      height: clamp(Math.round(Number(ov.bounds.height)), 280, 4000)
    };
  }
  out.overlay = {
    alphaInteractive: Number.isFinite(Number(ov.alphaInteractive)) ? clamp(Number(ov.alphaInteractive), 0.2, 1) : d.overlay.alphaInteractive,
    alphaClickThrough: Number.isFinite(Number(ov.alphaClickThrough)) ? clamp(Number(ov.alphaClickThrough), 0.1, 1) : d.overlay.alphaClickThrough,
    bounds
  };

  out.customInstructions = str(raw.customInstructions, '').slice(0, 4000);
  out.responseLanguage = str(raw.responseLanguage, 'auto').slice(0, 40) || 'auto';
  out.historyLimit = Number.isFinite(Number(raw.historyLimit)) ? clamp(Math.round(Number(raw.historyLimit)), 2, 40) : d.historyLimit;
  return out;
}

function configPath(userData) {
  return path.join(userData, 'config.json');
}

function loadConfig(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(userData), 'utf8'));
    return normalize(raw);
  } catch {
    return defaults();
  }
}

function saveConfig(userData, cfg) {
  const file = configPath(userData);
  fs.mkdirSync(userData, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

module.exports = { defaults, normalize, loadConfig, saveConfig, defaultPrompts };
