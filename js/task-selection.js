import { $, notify } from './ui.js';
import { openNotices } from './notices.js';
import { readTasks, saveTasks } from './task-store.js';

// The list owns the selection. Filtering only replaces its cards.
export function taskOrder(a,b) {
  return Number(b.pinned)-Number(a.pinned) ||
    Date.parse(b.publishedAt || b.updatedAt)-Date.parse(a.publishedAt || a.updatedAt);
}

export function setupSelection(refresh) {
  const list = $('task-results');
  const selected = new Set();
  const bar = $('batch-actions');
  const cards = () => [...list.querySelectorAll('[data-pick]')];
  let hold, suppressClick = false;
  function sync() {
    for (const button of bar.querySelectorAll('button')) button.disabled=!selected.size;
    bar.hidden=!selected.size;
    $('combine-tasks').disabled=selected.size<2;
    for (const section of list.querySelectorAll('[data-group]')) {
      const ids=[...section.querySelectorAll('[data-pick]')].map(b=>b.dataset.pick);
      const all=ids.every(id=>selected.has(id));
      const button=section.querySelector('[data-scope]');
      button.textContent=all?'取消全选':'全选';
      button.onclick=()=>{
        for(const id of ids) all?selected.delete(id):selected.add(id);
        sync();
      };
    }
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
  function change(remove) {
    try {
      const snapshot=readTasks();
      const ids=new Set(snapshot.tasks.filter(t=>selected.has(t.id) && t.publishedAt && !t.archived).map(t=>t.id));
      if(!ids.size || ids.size!==selected.size) return notify('任务已变化，请刷新后重新选择');
      if(remove && !confirm('确定永久删除选中的 '+ids.size+' 条任务及其修改稿？此操作无法撤销。')) return;
      const next=remove ? snapshot.tasks.filter(t=>!ids.has(t.id) && !ids.has(t.sourceId))
        : snapshot.tasks.map(t=>ids.has(t.id)?{...t,archived:true}:t);
      saveTasks(snapshot,next);
      refresh();
      notify((remove?'已删除 ':'已归档 ')+ids.size+' 条任务');
    } catch(e) {notify(e.message);}
  }
  $('archive-picked').onclick=()=>change(false);
  $('delete-picked').onclick=()=>change(true);
  $('cancel-pick').onclick=()=>{selected.clear();sync();};
  $('finish-tasks').onclick=()=>{
    try {
      const snapshot=readTasks();
      const targets=snapshot.tasks.filter(t=>selected.has(t.id) && t.publishedAt && !t.archived && t.status!=='已结束');
      if (!targets.length) return notify('没有可结束的任务');
      if (!confirm('确定将选中的 '+targets.length+' 条未结束任务一起设为「已结束」？')) return;
      const now=new Date().toISOString();
      const chosen=new Set(targets);
      saveTasks(snapshot,snapshot.tasks.map(t=>chosen.has(t)?{...t,status:'已结束',updatedAt:now}:t));
      refresh();
      notify('已结束 '+targets.length+' 条任务');
    } catch(e) {notify(e.message);}
  };
  $('combine-tasks').onclick=()=>{
    try {
      const snapshot = readTasks();
      const groups=['进行中','待开始','已结束'];
      const tasks=snapshot.tasks.filter(t=>selected.has(t.id) && t.publishedAt && !t.archived)
        .sort((a,b)=>groups.indexOf(a.status)-groups.indexOf(b.status) || taskOrder(a,b));
      if (tasks.length!==selected.size) return notify('所选任务已变更，请刷新后重新选择。');
      openNotices(snapshot,tasks);
    } catch (e) {notify(e.message);}
  };
  return {sync, dispose(){stop();selected.clear();sync();}};
}
