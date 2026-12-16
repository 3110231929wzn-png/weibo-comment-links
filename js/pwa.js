import { $, notify } from './ui.js';

let registration, installEvent, applying = false, refreshNeeded = false;

export async function initPwa() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installEvent = event;
    $('install').hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    $('install').hidden = true;
    installEvent = null;
    notify('应用已安装。');
  });
  if (!('serviceWorker' in navigator)) return;
  let controller = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const isUpdate = controller !== null;
    controller = navigator.serviceWorker.controller;
    if (applying) location.reload();
    else if (isUpdate) {
      refreshNeeded = true;
      $('update').hidden = false;
    }
  });
  try {
    registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    const available = () => { $('update').hidden = !registration.waiting && !refreshNeeded; };
    available();
    const watchInstall = () => registration.installing?.addEventListener('statechange', available);
    watchInstall();
    registration.addEventListener('updatefound', watchInstall);
    window.addEventListener('online', () => registration.update().catch(() => {}));
  } catch {
    notify('离线缓存未就绪，仍可在线使用。');
  }
}

export async function installApp() {
  if (!installEvent) return;
  const result = await installEvent.prompt();
  installEvent = null;
  $('install').hidden = true;
  if (result.outcome === 'dismissed') notify('也可以从浏览器菜单安装应用。');
}

export async function checkUpdate() {
  if (!registration) return notify('离线服务未就绪。');
  await registration.update();
  if (registration.waiting || refreshNeeded) $('update').hidden = false;
  else notify(registration.installing ? '正在下载更新。' : '当前为最新版本。');
}

export function applyUpdate() {
  if (document.querySelector('#tasks:not([hidden]) form') || $('modal').open || $('import-text').value.trim()) {
    return notify('请先保存当前编辑或处理待导入内容。');
  }
  if (refreshNeeded) return location.reload();
  if (registration?.waiting) {
    applying = true;
    registration.waiting.postMessage('APPLY_UPDATE');
  }
}
