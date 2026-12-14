const { app, BrowserWindow, screen } = require('electron');
app.setPath('userData', process.env.FLOWER_PERF_PROFILE);
// This disposable fixture never needs the user's OS credential store.
app.commandLine.appendSwitch('use-mock-keychain');
app.commandLine.appendSwitch('password-store', 'basic');
app.commandLine.appendSwitch('force-gpu-mem-available-mb', '2048');
app.whenReady().then(async () => {
  const isolatedInput = process.argv.includes('--redeven-smoke-run=long-thread-gate')
    || process.argv.includes('--redeven-smoke-run=sidebar-gate');
  const origin = isolatedInput ? screen.getPrimaryDisplay().workArea : undefined;
  const window = new BrowserWindow({ width: 1280, height: 900, show: !isolatedInput,
    ...(isolatedInput ? { focusable: false, x: origin.x, y: origin.y } : {}),
    // Match production Desktop: background windows retain live animations/timers.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  if (isolatedInput) {
    // Keep the real visible compositor and CDP input path without taking the
    // user's native keyboard focus. Use a deterministic primary-screen origin
    // instead of the OS-centered placement; never filter renderer input events.
    // Install isolation before showing the window.
    window.setIgnoreMouseEvents(true);
    window.webContents.on('before-input-event', event => event.preventDefault());
    window.showInactive();
  }
  await window.loadURL(process.env.FLOWER_PERF_URL);
});
app.on('window-all-closed', () => app.quit());
