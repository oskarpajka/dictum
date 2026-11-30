/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS Electron entry used only by the e2e test */
// "Another app" for the e2e test: a window with a focused textarea. Prints the textarea value on SIGUSR2, then exits.
const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 800, height: 300, title: 'DictumTarget' });
  await w.loadURL('data:text/html,<title>DictumTarget</title><textarea id=t autofocus style="width:95%;height:200px"></textarea>');
  w.focus();
  await w.webContents.executeJavaScript("document.getElementById('t').focus()");
  process.on('SIGUSR2', async () => {
    const v = await w.webContents.executeJavaScript("document.getElementById('t').value");
    process.stdout.write(`TEXTAREA:${JSON.stringify(v)}\n`);
    app.exit(0);
  });
  process.stdout.write('READY\n');
});
