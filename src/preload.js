'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set([
  'app:state',
  'config:get',
  'config:save',
  'config:reset',
  'provider:test',
  'provider:models',
  'chat:send',
  'chat:stop',
  'chat:reset',
  'prompt:run',
  'overlay:hide',
  'overlay:open-settings',
  'overlay:toggle-click-through',
  'overlay:focus-input',
  'settings:close',
  'open-external',
  'clipboard:write'
]);

const EVENTS = new Set([
  'chat:user',
  'chat:assistant-start',
  'chat:delta',
  'chat:done',
  'chat:error',
  'chat:reset',
  'overlay:state',
  'overlay:scroll',
  'config:changed',
  'capture:status'
]);

contextBridge.exposeInMainWorld('cheshire', {
  invoke(channel, ...args) {
    if (!INVOKE.has(channel)) return Promise.reject(new Error('Blocked channel: ' + channel));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel, listener) {
    if (!EVENTS.has(channel)) throw new Error('Blocked channel: ' + channel);
    const wrapped = (_event, ...args) => listener(...args);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  }
});
