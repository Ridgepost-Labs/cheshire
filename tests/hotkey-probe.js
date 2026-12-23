// Quick probe: which candidate accelerators can Electron register right now?
const { app, globalShortcut } = require('electron');
app.whenReady().then(() => {
  const list = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  for (const accel of list) {
    let ok = false;
    try {
      ok = globalShortcut.register(accel, () => {});
    } catch {}
    console.log((ok ? 'FREE   ' : 'TAKEN  ') + accel);
    if (ok) globalShortcut.unregister(accel);
  }
  app.quit();
});
