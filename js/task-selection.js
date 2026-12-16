import { $, notify } from './ui.js';
import { openNotices } from './notices.js';
import { readTasks } from './task-store.js';

// The list owns the selection. Filtering only replaces its cards.
export function setupSelection() {
  const list = $('task-results');
  const selected = new Set();
  const bar = $('batch-actions');
  const cards = () => [...list.querySelectorAll('[data-pick]')];
  let hold, suppressClick = false;
  function sync() {
    bar.hidden = !selected.size;
    list.classList.toggle('picking', selected.size>0);
    $('picked-count').textContent = `已选择 ${selected.size} 项`;
    for (const button of cards()) {
      const chosen = selected.has(button.dataset.pick);
      button.setAttribute('aria-pressed', String(chosen));
      const row=button.closest('article');
      row.classList.toggle('picked',chosen);
      for (const control of row.querySelectorAll('a,select,.task-pin')) {
        if (selected.size) control.tabIndex=-1;
        else control.removeAttribute('tabindex');
      }
    }
  }
  function toggle(button) {
    const id = button.dataset.pick;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    sync();
  }
  function stop() {
    clearTimeout(hold?.timer);
    hold = null;
  }
  list.onpointerdown = e => {
    stop();
    suppressClick=false;
    if (selected.size || !e.isPrimary || e.pointerType==='mouse' ||
        e.target.closest('button,select,.task-post')) return;
    const button = e.target.closest('article')?.querySelector('[data-pick]');
    if (!button) return;
    hold = {x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
      hold=null;
      suppressClick=true;
      toggle(button);
    },500)};
  };
  list.onpointermove = e => {
    if (hold && Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9) stop();
  };
  list.onpointercancel = list.onpointerup = list.onpointerleave = stop;
  list.oncontextmenu = e => {
    if (hold || suppressClick) e.preventDefault();
  };
  list.onclick = e => {
    const button = e.target.closest('article')?.querySelector('[data-pick]');
    if (!button || (!selected.size && !e.target.closest('[data-pick]'))) return;
    e.preventDefault();
    e.stopPropagation();
    if (!suppressClick || e.detail===0) toggle(button);
    suppressClick=false;
  };
  $('pick-visible').onclick=()=>{
    for(const button of cards()) selected.add(button.dataset.pick);
    sync();
  };
  $('cancel-pick').onclick=()=>{selected.clear();sync();};
  $('combine-tasks').onclick=()=>{
    try {
      const snapshot = readTasks();
      const available = new Map(snapshot.tasks.filter(t=>t.publishedAt && !t.archived).map(t=>[t.id,t]));
      const tasks = [...selected].map(id=>available.get(id));
      if (tasks.some(t=>!t)) return notify('所选任务已变更，请刷新后重新选择。');
      openNotices(snapshot,tasks);
    } catch (e) {notify(e.message);}
  };
  return {sync, dispose(){stop();selected.clear();sync();}};
}
