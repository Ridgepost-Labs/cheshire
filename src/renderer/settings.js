'use strict';
(function () {
  const api = window.cheshire;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  const HOTKEY_ORDER = ['toggleVisibility', 'toggleClickThrough', 'resetChat', 'scrollUp', 'scrollDown', 'moveUp', 'moveDown', 'moveLeft', 'moveRight'];
  const HOTKEY_LABELS = {
    toggleVisibility: 'Show / hide overlay',
    toggleClickThrough: 'Toggle click-through mode',
    resetChat: 'New chat (clear conversation)',
    scrollUp: 'Scroll answer up',
    scrollDown: 'Scroll answer down',
    moveUp: 'Move overlay up',
    moveDown: 'Move overlay down',
    moveLeft: 'Move overlay left',
    moveRight: 'Move overlay right'
  };

  const CODE_TOKENS = {
    Space: 'Space',
    Tab: 'Tab',
    Enter: 'Return',
    NumpadEnter: 'Return',
    Backspace: 'Backspace',
    Delete: 'Delete',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Home: 'Home',
    End: 'End',
    Insert: 'Insert',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`'
  };

  function keyToken(code, key) {
    if (!code) return null;
    let m;
    if ((m = code.match(/^Key([A-Z])$/))) return m[1];
    if ((m = code.match(/^Digit([0-9])$/))) return m[1];
    if ((m = code.match(/^Numpad([0-9])$/))) return 'num' + m[1];
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    if (CODE_TOKENS[code]) return CODE_TOKENS[code];
    return null;
  }

  function pretty(accel) {
    if (!accel) return '';
    return String(accel)
      .split('+')
      .map((p) =>
        p
          .trim()
          .replace('Control', 'Ctrl')
          .replace('Command', 'Cmd')
      )
      .join(' + ');
  }

  let state = { cfg: null, platform: 'win32', version: '1.1.2', userData: '', secretsEncrypted: false };
  let promptState = [];
  let hotkeyState = {};
  let activeRecording = null;

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  function setSaveStatus(text, cls) {
    const el = $('#save-status');
    el.textContent = text || '';
    el.className = 'save-status' + (cls ? ' ' + cls : '');
  }

  // ---------------------------------------------------------- hotkey recorder
  function cancelRecording() {
    if (activeRecording) {
      activeRecording.cleanup();
      activeRecording = null;
    }
  }

  function recordHotkey(btn, refresh, apply) {
    cancelRecording();
    btn.classList.add('recording');
    btn.textContent = 'Press keys…';
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') {
        finish(undefined);
        return;
      }
      const mods = [];
      if (e.ctrlKey) mods.push('Control');
      if (e.altKey) mods.push('Alt');
      if (e.shiftKey) mods.push('Shift');
      if (e.metaKey) mods.push('Command');
      const code = e.code || '';
      if (/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(code)) return; // wait for the main key
      if ((e.key === 'Backspace' || e.key === 'Delete') && mods.length === 0) {
        finish('');
        return;
      }
      const token = keyToken(code, e.key);
      if (!token) return;
      const isF = /^F([1-9]|1[0-9]|2[0-4])$/.test(token);
      if (!mods.length && !isF) {
        btn.textContent = 'Add Ctrl, Alt or Shift';
        setTimeout(() => {
          if (activeRecording && activeRecording.btn === btn) btn.textContent = 'Press keys…';
        }, 900);
        return;
      }
      finish([...mods, token].join('+'));
    };
    const finish = (accel) => {
      window.removeEventListener('keydown', onKey, true);
      activeRecording = null;
      btn.classList.remove('recording');
      if (accel !== undefined) apply(accel);
      refresh();
    };
    window.addEventListener('keydown', onKey, true);
    activeRecording = { btn, cleanup: () => window.removeEventListener('keydown', onKey, true) };
  }

  // ---------------------------------------------------------- provider form
  function providerFromForm() {
    return {
      type: $('#p-type').value,
      ollamaUrl: $('#p-ollamaUrl').value.trim(),
      model: $('#p-model').value.trim(),
      openaiBaseUrl: $('#p-openaiBaseUrl').value.trim(),
      openaiApiKey: $('#p-openaiApiKey').value.trim(),
      anthropicBaseUrl: $('#p-anthropicBaseUrl').value.trim(),
      anthropicApiKey: $('#p-anthropicApiKey').value.trim(),
      temperature: Number($('#p-temperature').value),
      maxTokens: Number($('#p-maxTokens').value)
    };
  }

  function updateProviderBlocks() {
    const type = $('#p-type').value;
    $$('.provider-block').forEach((b) => {
      b.style.display = b.dataset.provider === type ? 'block' : 'none';
    });
    $('#btn-load-models').style.display = type === 'ollama' ? '' : 'none';
    $('#model-status').textContent = '';
    $('#model-chips').innerHTML = '';
  }

  function fillProviderForm(p) {
    $('#p-type').value = p.type || 'ollama';
    $('#p-ollamaUrl').value = p.ollamaUrl || '';
    $('#p-model').value = p.model || '';
    $('#p-openaiBaseUrl').value = p.openaiBaseUrl || '';
    $('#p-openaiApiKey').value = p.openaiApiKey || '';
    $('#p-anthropicBaseUrl').value = p.anthropicBaseUrl || '';
    $('#p-anthropicApiKey').value = p.anthropicApiKey || '';
    $('#p-temperature').value = p.temperature;
    $('#p-maxTokens').value = p.maxTokens;
    updateProviderBlocks();
  }

  async function loadModels() {
    const btn = $('#btn-load-models');
    const status = $('#model-status');
    const chips = $('#model-chips');
    btn.disabled = true;
    status.textContent = 'Looking for Ollama…';
    status.className = 'hint';
    chips.innerHTML = '';
    try {
      const r = await api.invoke('provider:models', { ollamaUrl: $('#p-ollamaUrl').value.trim() });
      if (!r.ok) {
        status.textContent = 'Could not reach Ollama: ' + r.error;
        status.className = 'hint';
        status.style.color = '#ff9d9d';
        return;
      }
      status.style.color = '';
      const list = $('#modelList');
      list.innerHTML = '';
      const current = $('#p-model').value.trim();
      const count = r.models.length;
      const clickHint = count + ' model' + (count === 1 ? '' : 's') + ' installed. Click one to use it.';
      const setModel = (name) => {
        $('#p-model').value = name;
        chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.model === name));
        const mm = r.models.find((x) => x.name === name);
        if (mm && mm.vision === false) {
          status.textContent = 'Heads up: ' + name + ' has no vision capability — screenshots will be rejected. Pick one tagged vision, or run: ollama pull qwen2.5vl:3b';
          status.className = 'hint warn';
        } else {
          status.textContent = clickHint;
          status.className = 'hint';
        }
      };
      for (const m of r.models) {
        const opt = document.createElement('option');
        opt.value = m.name;
        list.appendChild(opt);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.dataset.model = m.name;
        chip.className = 'chip' + (m.name === current ? ' active' : '');
        chip.title = 'Use ' + m.name;
        const label = document.createElement('span');
        label.textContent = m.name + (m.size ? ' · ' + (m.size / 1e9).toFixed(1) + ' GB' : '');
        chip.appendChild(label);
        if (m.vision === true) {
          const tag = document.createElement('span');
          tag.className = 'tag vision';
          tag.textContent = 'vision';
          chip.appendChild(tag);
        } else if (m.vision === false) {
          const tag = document.createElement('span');
          tag.className = 'tag textonly';
          tag.textContent = 'text only';
          chip.appendChild(tag);
        }
        chip.addEventListener('click', () => setModel(m.name));
        chips.appendChild(chip);
      }
      if (count) {
        const cur = r.models.find((x) => x.name === current);
        if (cur) setModel(current);
        else status.textContent = clickHint;
      } else {
        status.textContent = 'No models installed yet. In a terminal run: ollama pull qwen2.5vl:3b';
      }
    } catch (err) {
      status.textContent = 'Could not load models: ' + (err.message || err);
    } finally {
      btn.disabled = false;
    }
  }

  async function testConnection() {
    const out = $('#test-result');
    const provider = providerFromForm();
    if (!provider.model) {
      out.className = 'test-result err';
      out.textContent = 'Pick a model first.';
      return;
    }
    out.className = 'test-result pending';
    out.textContent = 'Testing…';
    $('#btn-test').disabled = true;
    try {
      const r = await api.invoke('provider:test', provider);
      if (r.ok) {
        out.className = 'test-result ok';
        out.textContent = `✓ Connected in ${(r.ms / 1000).toFixed(1)}s${r.reply ? ' — reply: “' + r.reply.replace(/\s+/g, ' ').slice(0, 60) + '”' : ''}`;
      } else {
        out.className = 'test-result err';
        out.textContent = '✗ ' + r.error;
      }
    } catch (err) {
      out.className = 'test-result err';
      out.textContent = '✗ ' + (err.message || err);
    } finally {
      $('#btn-test').disabled = false;
    }
  }

  // ---------------------------------------------------------- prompts
  function renderPrompts() {
    const list = $('#prompt-list');
    list.innerHTML = '';
    promptState.forEach((p, idx) => {
      const card = document.createElement('div');
      card.className = 'prompt-card';

      const top = document.createElement('div');
      top.className = 'prompt-top';

      const name = document.createElement('input');
      name.type = 'text';
      name.className = 'prompt-name';
      name.placeholder = 'Prompt name';
      name.value = p.name || '';
      name.addEventListener('input', () => {
        p.name = name.value;
      });

      const hkBtn = document.createElement('button');
      hkBtn.type = 'button';
      hkBtn.className = 'btn hk-btn';
      hkBtn.title = 'Click, then press the shortcut';
      const paintHk = () => {
        hkBtn.textContent = p.hotkey ? pretty(p.hotkey) : 'Set shortcut';
        hkBtn.classList.toggle('empty', !p.hotkey);
      };
      paintHk();
      hkBtn.addEventListener('click', () =>
        recordHotkey(hkBtn, paintHk, (accel) => {
          p.hotkey = accel;
        })
      );

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn danger small';
      del.textContent = 'Remove';
      del.addEventListener('click', () => {
        cancelRecording();
        promptState.splice(idx, 1);
        renderPrompts();
      });

      top.append(name, hkBtn, del);

      const ta = document.createElement('textarea');
      ta.rows = 3;
      ta.placeholder = 'Standing instruction sent with every capture…';
      ta.value = p.text || '';
      ta.addEventListener('input', () => {
        p.text = ta.value;
      });

      card.append(top, ta);
      list.appendChild(card);
    });
  }

  // ---------------------------------------------------------- shortcuts tab
  function renderHotkeys() {
    const list = $('#hotkey-list');
    list.innerHTML = '';
    for (const key of HOTKEY_ORDER) {
      const row = document.createElement('div');
      row.className = 'hk-row';
      const label = document.createElement('div');
      label.className = 'hk-label';
      label.textContent = HOTKEY_LABELS[key];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn hk-btn';
      const paint = () => {
        btn.textContent = hotkeyState[key] ? pretty(hotkeyState[key]) : 'Not set';
        btn.classList.toggle('empty', !hotkeyState[key]);
      };
      paint();
      btn.addEventListener('click', () =>
        recordHotkey(btn, paint, (accel) => {
          hotkeyState[key] = accel;
        })
      );
      row.append(label, btn);
      list.appendChild(row);
    }
  }

  // ---------------------------------------------------------- appearance
  function fillAppearance(cfg) {
    $('#a-interactive').value = cfg.overlay.alphaInteractive;
    $('#a-clickthrough').value = cfg.overlay.alphaClickThrough;
    $('#v-interactive').textContent = Math.round(cfg.overlay.alphaInteractive * 100) + '%';
    $('#v-clickthrough').textContent = Math.round(cfg.overlay.alphaClickThrough * 100) + '%';
    $('#a-language').value = cfg.responseLanguage || 'auto';
    if ($('#a-language').value !== (cfg.responseLanguage || 'auto')) $('#a-language').value = 'auto';
    $('#a-history').value = cfg.historyLimit;
    $('#a-custom').value = cfg.customInstructions || '';
  }

  function renderAbout() {
    $('#about-version').textContent = state.version;
    $('#about-platform').textContent = state.platform;
    const cfgPath = state.userData ? state.userData.replace(/[\\/]$/, '') + (state.platform === 'win32' ? '\\' : '/') + 'config.json' : '—';
    $('#about-config').textContent = cfgPath;
    const ua = navigator.userAgent || '';
    const ev = (ua.match(/Electron\/([\d.]+)/) || [])[1];
    const cv = (ua.match(/Chrome\/([\d.]+)/) || [])[1];
    $('#about-runtime').textContent = `Electron ${ev || '?'} · Chromium ${cv || '?'}`;
    $('#side-version').textContent = 'v' + state.version;

    const rows = [];
    const kbdJoin = (accel) => pretty(accel).split(' + ').map((k) => '<kbd>' + escapeText(k) + '</kbd>').join('+');
    for (const key of HOTKEY_ORDER) {
      if (hotkeyState[key]) rows.push(`<div class="hk-row"><span>${escapeText(HOTKEY_LABELS[key])}</span><span>${kbdJoin(hotkeyState[key])}</span></div>`);
    }
    for (const p of promptState) {
      if (p.hotkey) rows.push(`<div class="hk-row"><span>Capture — ${escapeText(p.name)}</span><span>${kbdJoin(p.hotkey)}</span></div>`);
    }
    $('#about-hotkeys').innerHTML = rows.join('') || '<span class="hint">No shortcuts set.</span>';
    const secretsEl = $('#about-secrets');
    if (secretsEl) secretsEl.textContent = state.secretsEncrypted ? 'Encrypted with the OS keystore' : 'Plain (no OS keystore available)';
  }

  function escapeText(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------------------------------------------------------- save
  async function save() {
    cancelRecording();
    const provider = providerFromForm();
    const cfg = {
      ...state.cfg,
      provider,
      prompts: promptState.map((p) => ({ id: p.id, name: String(p.name || '').trim() || 'Prompt', hotkey: p.hotkey || '', text: p.text || '' })),
      hotkeys: { ...hotkeyState },
      overlay: {
        ...state.cfg.overlay,
        alphaInteractive: Number($('#a-interactive').value),
        alphaClickThrough: Number($('#a-clickthrough').value)
      },
      customInstructions: $('#a-custom').value,
      responseLanguage: $('#a-language').value,
      historyLimit: Number($('#a-history').value)
    };
    $('#btn-save').disabled = true;
    try {
      const r = await api.invoke('config:save', cfg);
      const got = await api.invoke('config:get');
      state.cfg = got.config;
      promptState = state.cfg.prompts.map((p) => ({ ...p }));
      hotkeyState = { ...state.cfg.hotkeys };
      if (r.failed && r.failed.length) {
        const msg = r.failed.map((f) => `${f.label} (${pretty(f.accel)})`).join(', ');
        setSaveStatus('Saved, but these shortcuts could not be registered: ' + msg + '. Another app may own them.', 'err');
      } else {
        setSaveStatus('Saved — shortcuts are live.', 'ok');
        toast('Settings saved');
      }
      renderAbout();
    } catch (err) {
      setSaveStatus('Could not save: ' + (err.message || err), 'err');
    } finally {
      $('#btn-save').disabled = false;
    }
  }

  // ---------------------------------------------------------- boot
  function applyConfig(cfg) {
    state.cfg = cfg;
    promptState = cfg.prompts.map((p) => ({ ...p }));
    hotkeyState = { ...cfg.hotkeys };
    fillProviderForm(cfg.provider);
    renderPrompts();
    renderHotkeys();
    fillAppearance(cfg);
    renderAbout();
  }

  (async function boot() {
    try {
      const got = await api.invoke('config:get');
      state.platform = got.platform || 'win32';
      state.version = got.version || '1.1.2';
      state.userData = got.userData || '';
      state.secretsEncrypted = !!got.secretsEncrypted;
      applyConfig(got.config);
    } catch (err) {
      setSaveStatus('Failed to load settings: ' + (err.message || err), 'err');
    }

    // nav
    $('#nav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-item');
      if (!btn) return;
      cancelRecording();
      $$('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
      $$('.section').forEach((s) => s.classList.toggle('active', s.dataset.section === btn.dataset.section));
      $('#scroll').scrollTop = 0;
    });

    $('#p-type').addEventListener('change', updateProviderBlocks);
    $('#btn-load-models').addEventListener('click', loadModels);
    $('#btn-test').addEventListener('click', testConnection);
    $('#btn-add-prompt').addEventListener('click', () => {
      promptState.push({ id: 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: 'New prompt', hotkey: '', text: '' });
      renderPrompts();
      const cards = $$('#prompt-list .prompt-card');
      const last = cards[cards.length - 1];
      if (last) {
        last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        last.querySelector('.prompt-name')?.focus();
      }
    });

    const syncSlider = (id, label) => {
      const el = $(id);
      el.addEventListener('input', () => {
        $(label).textContent = Math.round(Number(el.value) * 100) + '%';
      });
    };
    syncSlider('#a-interactive', '#v-interactive');
    syncSlider('#a-clickthrough', '#v-clickthrough');

    $('#btn-save').addEventListener('click', save);
    $('#btn-close').addEventListener('click', () => api.invoke('settings:close'));
    $('#btn-reset-config').addEventListener('click', async () => {
      if (!window.confirm('Reset all Cheshire settings to defaults? Prompts, shortcuts, provider and appearance will be restored.')) return;
      cancelRecording();
      try {
        const r = await api.invoke('config:reset');
        if (r && r.ok) {
          applyConfig(r.config);
          setSaveStatus('All settings restored to defaults.', 'ok');
          toast('Defaults restored');
        }
      } catch (err) {
        setSaveStatus('Could not reset: ' + (err.message || err), 'err');
      }
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    });
  })();
})();
