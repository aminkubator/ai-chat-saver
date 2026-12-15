// Run: CHROME=/path/to/chrome-headless-shell node test.js   (runs test.html in headless Chrome)
// Waits for the page's result over DevTools in real time: --dump-dom with virtual time stalls on async image decoding.
const { spawn } = require('child_process');
const path = require('path');

const url = 'file://' + path.join(__dirname, 'test.html');
const chrome = spawn(process.env.CHROME || 'google-chrome',
  ['--headless', '--disable-gpu', '--remote-debugging-port=0', url], { stdio: ['ignore', 'ignore', 'pipe'] });
const done = (result, code) => { console.log(result); chrome.kill(); process.exit(code); };
setTimeout(() => done('FAIL: timeout'), 20000);

let log = '';
chrome.stderr.on('data', async chunk => {
  const port = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(log += chunk)?.[1];
  if (!port || log.includes('\0')) return;
  log += '\0'; // connect once
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(pages.find(p => p.url === url).webSocketDebuggerUrl);
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
    awaitPromise: true, returnByValue: true,
    expression: `new Promise(r => setInterval(() => document.getElementById('result')?.textContent && r(document.getElementById('result').textContent), 50))`,
  } }));
  ws.onmessage = ({ data }) => {
    const result = JSON.parse(data).result?.result?.value ?? 'FAIL: ' + data;
    done(result, result === 'PASS' ? 0 : 1);
  };
});
