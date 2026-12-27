import { mountTeahouse } from './client.ts';

// Extracted from the same template as the legacy /teahouse bookmark at build time.
declare const __SANSPHASE_TEAHOUSE_ROOM__: string;

export async function mountCommunityTeahouse(host: HTMLElement, signal: AbortSignal) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = '/teahouse.css';
  const ready = new Promise<void>((resolve, reject) => {
    style.onload = () => resolve();
    style.onerror = reject;
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  // Keep the community's own loading / retry content visible until the styles arrive.
  root.replaceChildren(style, document.createElement('slot'));
  await ready;
  if (signal.aborted || !host.isConnected) return;
  const template = document.createElement('template');
  template.innerHTML = __SANSPHASE_TEAHOUSE_ROOM__;
  root.querySelector('slot')!.replaceWith(template.content);
  host.replaceChildren();
  const syncTheme = () => { host.dataset.theme = document.body.dataset.communityTheme || 'light'; };
  syncTheme();
  let unmount: () => void;
  try {
    unmount = mountTeahouse(root);
  } catch (error) {
    root.replaceChildren(document.createElement('slot'));
    throw error;
  }
  const observer = new MutationObserver(syncTheme);
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-community-theme'] });
  signal.addEventListener('abort', () => {
    observer.disconnect();
    unmount();
  }, { once: true });
}
