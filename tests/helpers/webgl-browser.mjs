// Optional GPU and UI tests use a fresh browser profile; never attach to user tabs.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// SmoothScroll uses native scrolling without a fine pointer or with reduced
// motion. The wheel tests still exercise real input in both modes.
export const v3ScrollReady = `(matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches
  ? document.documentElement.matches('.lenis:not(.lenis-stopped)')
  : !document.documentElement.matches('.lenis, .lenis-stopped') && getComputedStyle(document.documentElement).overflowY !== 'hidden')`;

export async function evaluateInWebGLBrowser(browserPath, expression, pageUrl = 'about:blank', beforeEvaluate) {
  const prefix = join(tmpdir(), 'sansphase-webgl-test-');
  const profile = await mkdtemp(prefix);
  const browser = spawn(browserPath, ['--headless=new', '--no-first-run',
    '--no-default-browser-check', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--enable-unsafe-swiftshader', 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
  let socket, launchError;
  browser.on('error', error => { launchError = error; });
  const stopped = new Promise(resolve => browser.once('exit', resolve));
  try {
    let port;
    // A cold Linux runner may need more than ten seconds for the first
    // Chrome profile. Stop immediately on exit, before running any assertion.
    const deadline = performance.now() + 30_000;
    while (performance.now() < deadline) {
      if (launchError) throw launchError;
      if (browser.exitCode !== null || browser.signalCode !== null) {
        throw new Error(`Test browser exited during startup (${browser.exitCode ?? browser.signalCode})`);
      }
      port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then(s => s.split('\n')[0], () => null);
      if (port) break;
      await delay(100);
    }
    if (!port) throw new Error('Test browser did not start in 30 seconds');
    const tabs = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    if (pageUrl !== 'about:blank') await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { socket.removeEventListener('message', receive); reject(new Error('Test page load timed out')); }, 30000);
      const receive = event => {
        const message = JSON.parse(event.data);
        if (message.id === 90) socket.send(JSON.stringify({ id: 91, method: 'Page.navigate', params: { url: pageUrl } }));
        if (message.method === 'Page.loadEventFired') {
          clearTimeout(timer); socket.removeEventListener('message', receive); resolve();
        }
      };
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id: 90, method: 'Page.enable' }));
    });
    // Optional real-input setup shares this helper's isolated profile and cleanup.
    if (beforeEvaluate) {
      let timer;
      try {
        await Promise.race([beforeEvaluate(socket), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Browser input setup timed out')), 30_000); })]);
      } finally { clearTimeout(timer); }
    }
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Browser evaluation timed out')), 30000);
      socket.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        clearTimeout(timer);
        if (message.error || message.result?.exceptionDetails)
          reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
        else resolve(message.result.result.value);
      });
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true } }));
    });
    socket.send(JSON.stringify({ id: 2, method: 'Browser.close' }));
    return result;
  } finally {
    socket?.close();
    browser.kill();
    await Promise.race([stopped, delay(2000)]);
    // Only the exact fresh profile made above is eligible for recursive cleanup.
    const owned = resolve(profile);
    if (!owned.startsWith(resolve(tmpdir()) + sep + 'sansphase-webgl-test-'))
      throw new Error('Refusing to clean an unexpected GPU-test profile');
    await rm(owned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
