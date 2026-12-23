'use strict';
(function () {
  const api = window.cheshire;
  const $ = (s) => document.querySelector(s);
  const els = {
    shell: $('#shell'),
    status: $('.status'),
    statusText: $('#statusText'),
    banner: $('#banner'),
    scroller: $('#scroller'),
    empty: $('#empty'),
    emptyLead: $('#emptyLead'),
    emptyKeys: $('#emptyKeys'),
    list: $('#list'),
    capturing: $('#capturing'),
    input: $('#input'),
    btnCapture: $('#btn-capture'),
    btnSend: $('#btn-send'),
    btnStop: $('#btn-stop'),
    btnGhost: $('#btn-ghost'),
    btnReset: $('#btn-reset'),
    btnSettings: $('#btn-settings'),
    btnHide: $('#btn-hide'),
    hints: $('#hints'),
    lightbox: $('#lightbox'),
    lightboxImg: $('#lightboxImg')
  };

  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let chat = [];
  let hints = { prompts: [], hotkeys: {} };
  let platform = 'win32';
  let streamingId = null;
  let streamBuf = '';
  let streamContent = null;
  let renderTimer = null;
  let captureTimer = null;
  let pinned = true;
  let lastState = { clickThrough: false, streaming: false };

  // ------------------------------------------------------------ hotkey formatting
  function prettyKey(token) {
    const mac = platform === 'darwin';
    return token
      .replace('Control', mac ? '⌃' : 'Ctrl')
      .replace('Command', mac ? '⌘' : 'Cmd')
      .replace('Alt', mac ? '⌥' : 'Alt')
      .replace('Shift', mac ? '⇧' : 'Shift');
  }
  function kbd(accel) {
    if (!accel) return '';
    return String(accel)
      .split('+')
      .map((p) => '<kbd>' + escapeHtml(prettyKey(p.trim())) + '</kbd>')
      .join('+');
  }

  function primaryPrompt() {
    return hints.prompts.find((p) => p.hotkey) || hints.prompts[0] || null;
  }

  function renderHints() {
    const hk = hints.hotkeys || {};
    const parts = [];
    const pp = primaryPrompt();
    if (pp && pp.hotkey) parts.push('<span class="hint">' + kbd(pp.hotkey) + ' ' + escapeHtml(pp.name) + '</span>');
    if (hk.toggleVisibility) parts.push('<span class="hint">' + kbd(hk.toggleVisibility) + ' hide</span>');
    if (hk.toggleClickThrough) parts.push('<span class="hint">' + kbd(hk.toggleClickThrough) + ' click-through</span>');
    if (hk.resetChat) parts.push('<span class="hint">' + kbd(hk.resetChat) + ' new chat</span>');
    els.hints.innerHTML = parts.join('');

    // Empty-state key list (click a chip to capture and run that prompt)
    const keyRows = [];
    for (const p of hints.prompts) {
      if (p.hotkey) {
        keyRows.push(
          '<button type="button" class="keyrow" data-prompt-id="' +
            escapeHtml(p.id) +
            '" title="Capture the screen and run this prompt">' +
            kbd(p.hotkey) +
            '<span>' +
            escapeHtml(p.name) +
            '</span></button>'
        );
      }
    }
    if (!keyRows.length) {
      els.emptyLead.textContent = 'No capture hotkey is set yet. Open Settings to assign one.';
    } else {
      els.emptyLead.textContent = 'Capture your screen and get an answer from your own model.';
    }
    els.emptyKeys.innerHTML = keyRows.slice(0, 6).join('');
    if (els.btnCapture) {
      els.btnCapture.title = pp && pp.hotkey ? `Capture screen & answer (${prettyKey(pp.hotkey)})` : 'Capture screen & answer';
    }
  }

  function renderFailures(failures) {
    if (!failures || !failures.length) {
      els.banner.classList.add('hidden');
      els.banner.textContent = '';
      return;
    }
    const labels = failures.map((f) => `${f.label} (${f.accel})`).join(', ');
    els.banner.textContent = `Shortcut unavailable: ${labels}. Another app — ScreenHelp, if it's running — may own it. Change it in Settings or quit the other app.`;
    els.banner.classList.remove('hidden');
  }

  function renderStatus() {
    const cl = els.status.classList;
    cl.remove('working', 'ghost');
    if (lastState.clickThrough) {
      els.statusText.textContent = 'Click-through — press ' + prettyKey((hints.hotkeys || {}).toggleClickThrough || 'Control+Shift+X') + ' to exit';
      cl.add('ghost');
    } else if (lastState.streaming) {
      els.statusText.textContent = 'Answering…';
      cl.add('working');
    } else {
      els.statusText.textContent = 'Ready';
    }
  }

  // ------------------------------------------------------------ message rendering
  function updateEmpty() {
    els.empty.style.display = chat.length === 0 ? 'flex' : 'none';
  }

  function nearBottom() {
    return els.scroller.scrollHeight - els.scroller.scrollTop - els.scroller.clientHeight < 110;
  }
  function scrollToBottom(force) {
    if (force || pinned) els.scroller.scrollTop = els.scroller.scrollHeight;
  }

  function renderUser(msg) {
    const wrap = document.createElement('div');
    wrap.className = 'msg user';
    wrap.dataset.id = msg.id || '';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (msg.label) {
      const chip = document.createElement('div');
      chip.className = 'chip';
      chip.textContent = msg.label;
      bubble.appendChild(chip);
    }
    const text = document.createElement('div');
    text.className = 'bubble-text';
    text.textContent = msg.text || '';
    bubble.appendChild(text);
    if (msg.image) {
      const img = document.createElement('img');
      img.className = 'thumb';
      img.src = msg.image;
      img.alt = 'Screen capture';
      img.addEventListener('click', () => openLightbox(msg.image));
      bubble.appendChild(img);
    }
    wrap.appendChild(bubble);
    els.list.appendChild(wrap);
  }

  function assistantShell() {
    const wrap = document.createElement('div');
    wrap.className = 'msg assistant';
    const who = document.createElement('div');
    who.className = 'who';
    who.innerHTML = '<i></i>Cheshire';
    wrap.appendChild(who);
    const md = document.createElement('div');
    md.className = 'md';
    wrap.appendChild(md);
    return { wrap, md };
  }

  function errorBoxHtml(message) {
    return (
      '<div class="error-box"><div class="err-title">Something went wrong</div><div>' +
      escapeHtml(message || 'Unknown error') +
      '</div><button class="link-btn" type="button" data-action="settings">Open Settings</button></div>'
    );
  }

  function addCopyAnswer(wrap, rawText) {
    if (!rawText || !rawText.trim()) return;
    const row = document.createElement('div');
    row.className = 'msg-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-answer';
    btn.textContent = 'Copy';
    btn.title = 'Copy answer as markdown';
    btn.addEventListener('click', () => {
      api.invoke('clipboard:write', rawText).then(() => {
        btn.textContent = 'Copied';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copy';
          btn.classList.remove('copied');
        }, 1200);
      });
    });
    row.appendChild(btn);
    wrap.appendChild(row);
  }

  function renderAssistant(msg) {
    const { wrap, md } = assistantShell();
    wrap.dataset.id = msg.id || '';
    md.innerHTML = window.CheshireMD.render(msg.text || '');
    if (msg.stopped) {
      const note = document.createElement('div');
      note.className = 'msg-note';
      note.textContent = 'Stopped.';
      wrap.appendChild(note);
    }
    if (msg.error) {
      wrap.insertAdjacentHTML('beforeend', errorBoxHtml(msg.error));
    }
    addCopyAnswer(wrap, msg.text);
    els.list.appendChild(wrap);
  }

  function rerenderAll() {
    els.list.innerHTML = '';
    for (const m of chat) {
      if (m.role === 'user') renderUser(m);
      else renderAssistant(m);
    }
    updateEmpty();
    scrollToBottom(true);
  }

  function openLightbox(src) {
    els.lightboxImg.src = src;
    els.lightbox.classList.add('open');
  }

  // ------------------------------------------------------------ streaming
  function flushStream() {
    renderTimer = null;
    if (!streamContent) return;
    streamContent.innerHTML = window.CheshireMD.render(streamBuf) + '<span class="caret"></span>';
    scrollToBottom(false);
  }
  function scheduleStreamRender() {
    if (!renderTimer) renderTimer = setTimeout(flushStream, 70);
  }

  function startAssistant(id) {
    streamingId = id;
    streamBuf = '';
    const { wrap, md } = assistantShell();
    wrap.dataset.id = id;
    els.list.appendChild(wrap);
    streamContent = md;
    md.innerHTML = '<span class="caret"></span>';
    scrollToBottom(true);
  }

  function finishAssistant(msg) {
    if (streamContent && msg.id === streamingId) {
      const wrap = streamContent.closest('.msg');
      streamContent.innerHTML = window.CheshireMD.render(msg.text || '');
      if (msg.stopped) {
        const note = document.createElement('div');
        note.className = 'msg-note';
        note.textContent = 'Stopped.';
        wrap.appendChild(note);
      }
      if (msg.error) wrap.insertAdjacentHTML('beforeend', errorBoxHtml(msg.error));
      addCopyAnswer(wrap, msg.text);
      if (msg.text && msg.text.trim()) {
        // Replace the placeholder message in the chat array
        chat.push({ id: msg.id, role: 'assistant', text: msg.text, ts: msg.ts, stopped: msg.stopped });
      }
    } else {
      renderAssistant(msg);
      chat.push(msg);
    }
    streamingId = null;
    streamBuf = '';
    streamContent = null;
    updateEmpty();
    scrollToBottom(false);
  }

  function showCapturing(on) {
    els.capturing.classList.toggle('hidden', !on);
    if (on) {
      clearTimeout(captureTimer);
      captureTimer = setTimeout(() => els.capturing.classList.add('hidden'), 9000);
    } else {
      clearTimeout(captureTimer);
    }
  }

  function setStreamingUI(streaming) {
    lastState.streaming = !!streaming;
    els.btnSend.classList.toggle('hidden', !!streaming);
    els.btnStop.classList.toggle('hidden', !streaming);
    elStatusUpdate();
  }
  function elStatusUpdate() {
    renderStatus();
  }

  // ------------------------------------------------------------ actions
  async function send() {
    const text = els.input.value.trim();
    if (!text) return;
    els.input.value = '';
    autoGrow();
    await api.invoke('chat:send', { text });
    els.input.focus();
  }

  function autoGrow() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 112) + 'px';
  }

  els.input.addEventListener('input', autoGrow);
  els.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape') {
      els.input.blur();
    }
  });
  els.btnSend.addEventListener('click', send);
  els.btnStop.addEventListener('click', () => api.invoke('chat:stop'));
  els.btnCapture.addEventListener('click', () => {
    const pp = primaryPrompt();
    if (!pp) api.invoke('overlay:open-settings');
    else api.invoke('prompt:run', pp.id);
  });
  els.emptyKeys.addEventListener('click', (e) => {
    const b = e.target.closest('[data-prompt-id]');
    if (b) api.invoke('prompt:run', b.getAttribute('data-prompt-id'));
  });
  els.btnGhost.addEventListener('click', () => api.invoke('overlay:toggle-click-through'));
  els.btnReset.addEventListener('click', () => api.invoke('chat:reset'));
  els.btnSettings.addEventListener('click', () => api.invoke('overlay:open-settings'));
  els.btnHide.addEventListener('click', () => api.invoke('overlay:hide'));
  els.lightbox.addEventListener('click', () => els.lightbox.classList.remove('open'));

  els.list.addEventListener('click', (e) => {
    const copy = e.target.closest('.copy-btn');
    if (copy) {
      const code = copy.closest('.codeblock')?.querySelector('code')?.textContent || '';
      api.invoke('clipboard:write', code).then(() => {
        copy.textContent = 'Copied';
        copy.classList.add('copied');
        setTimeout(() => {
          copy.textContent = 'Copy';
          copy.classList.remove('copied');
        }, 1200);
      });
      return;
    }
    const link = e.target.closest('a.md-link');
    if (link) {
      e.preventDefault();
      api.invoke('open-external', link.getAttribute('href'));
      return;
    }
    const act = e.target.closest('[data-action="settings"]');
    if (act) api.invoke('overlay:open-settings');
  });

  els.scroller.addEventListener('scroll', () => {
    pinned = nearBottom();
  });

  // ------------------------------------------------------------ engine events
  api.on('chat:user', (msg) => {
    showCapturing(false);
    chat.push(msg);
    renderUser(msg);
    updateEmpty();
    pinned = true;
    scrollToBottom(true);
  });

  api.on('capture:status', ({ state }) => {
    showCapturing(state === 'capturing');
  });

  api.on('chat:assistant-start', ({ id }) => {
    startAssistant(id);
  });

  api.on('chat:delta', ({ id, text }) => {
    if (id !== streamingId) return;
    streamBuf += text;
    scheduleStreamRender();
  });

  api.on('chat:done', (msg) => {
    if (msg.id === streamingId) {
      finishAssistant(msg);
    } else if (msg.role === 'assistant') {
      chat.push(msg);
      renderAssistant(msg);
      updateEmpty();
      scrollToBottom(false);
    }
  });

  api.on('chat:error', (payload) => {
    if (!payload || payload.silent) return;
    showCapturing(false);
    const id = payload.id;
    if (streamingId && id === streamingId && streamContent) {
      const wrap = streamContent.closest('.msg');
      streamContent.innerHTML = window.CheshireMD.render(streamBuf);
      wrap.insertAdjacentHTML('beforeend', errorBoxHtml(payload.message));
      streamingId = null;
      streamBuf = '';
      streamContent = null;
    } else {
      const { wrap } = assistantShell();
      wrap.innerHTML = '<div class="who"><i></i>Cheshire</div>' + errorBoxHtml(payload.message);
      els.list.appendChild(wrap);
      updateEmpty();
      scrollToBottom(true);
    }
    updateEmpty();
  });

  api.on('chat:reset', () => {
    chat = [];
    streamingId = null;
    streamBuf = '';
    streamContent = null;
    els.list.innerHTML = '';
    updateEmpty();
    setStreamingUI(false);
  });

  api.on('overlay:state', (st) => {
    lastState.clickThrough = !!st.clickThrough;
    lastState.streaming = !!st.streaming;
    els.btnGhost.classList.toggle('active', !!st.clickThrough);
    els.shell.classList.toggle('ghost', !!st.clickThrough);
    if (typeof st.streaming === 'boolean') setStreamingUI(st.streaming);
    if (st.hotkeyFailures) renderFailures(st.hotkeyFailures);
    renderStatus();
  });

  api.on('overlay:scroll', (dir) => {
    els.scroller.scrollBy({ top: dir * 260, behavior: 'smooth' });
  });

  api.on('config:changed', (h) => {
    hints = h || hints;
    platform = hints.platform || platform;
    renderHints();
  });

  // ------------------------------------------------------------ boot
  (async function boot() {
    try {
      const boot = await api.invoke('app:state');
      chat = boot.messages || [];
      hints = boot.hints || hints;
      platform = (boot.state && boot.state.platform) || platform;
      lastState.clickThrough = !!(boot.state && boot.state.clickThrough);
      lastState.streaming = !!(boot.state && boot.state.streaming);
      els.btnGhost.classList.toggle('active', lastState.clickThrough);
      els.shell.classList.toggle('ghost', lastState.clickThrough);
      renderHints();
      renderFailures(boot.state && boot.state.hotkeyFailures);
      rerenderAll();
      setStreamingUI(lastState.streaming);
      autoGrow();
    } catch (err) {
      console.error('boot failed', err);
    }
  })();
})();
