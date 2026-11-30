/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS Electron entry used only by the e2e test */
// "Another app" for the e2e test: a window with a focused textarea. Prints the textarea value on SIGUSR2, then exits.
const { app, BrowserWindow, clipboard, nativeImage } = require('electron');

app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 800, height: 300, title: 'DictumTarget' });
  await w.loadURL('data:text/html,<title>DictumTarget</title><textarea id=t autofocus style="width:95%;height:200px"></textarea>');
  w.focus();
  await w.webContents.executeJavaScript("document.getElementById('t').focus()");
  process.on('SIGUSR2', async () => {
    const v = await w.webContents.executeJavaScript("document.getElementById('t').value");
    const after = { text: clipboard.readText(), hasImage: !clipboard.readImage().isEmpty() };
    process.stdout.write(`CLIPBOARD:${JSON.stringify(after)}\n`);
    process.stdout.write(`TEXTAREA:${JSON.stringify(v)}\n`);
    app.exit(0);
  });
  // The user's clipboard holds an image plus text before dictating (a 4x4 red bitmap, BGRA).
  const image = nativeImage.createFromBitmap(Buffer.from(Array(16).fill([0, 0, 255, 255]).flat()), { width: 4, height: 4 });
  clipboard.write({ text: 'user text', image });
  process.stdout.write(`BEFORE:${JSON.stringify({ hasImage: !clipboard.readImage().isEmpty() })}\n`);
  process.stdout.write('READY\n');
});
