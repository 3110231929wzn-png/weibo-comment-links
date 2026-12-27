import { setupSelection, taskOrder } from './task-selection.js';
import { openNotices } from './notices.js';
import { $, esc, copy, notify, download, options } from './ui.js';
import { draftFields, taskCategories, taskKey, readTasks, saveTasks, serialize, parseTaskBackup, statuses, extractLinks } from './task-store.js';

const root = $('tasks');
const choices = (values, current) => options(values.map(v => [v,v]), current);
const date = value => value ? new Date(value).toLocaleString('zh-CN',{hour12:false}) : '未发布';
const minute = value => value.replace('T',' ') || '未设置';
const label = t => esc(t.title || '未命名草稿');
function badge(t) {
  if (!t.publishedAt || t.archived) return `<span class="pill passive-status">${t.archived?'已归档':'草稿'}</span>`;
  return `<select class="pill quick-status" data-status="${t.status}" data-task="${t.id}" aria-label="修改状态：${label(t)}">${choices(statuses,t.status)}</select>`;
}

function updateStatus(snapshot, control) {
  const task = snapshot.tasks.find(t => t.id === control.dataset.task);
  const status = control.value;
  if (!task?.publishedAt || task.archived || task.status === status) return;
  const updated = {...task, status, updatedAt:new Date().toISOString()};
  try {
    saveTasks(snapshot, snapshot.tasks.map(t => t === task ? updated : t));
  } catch (error) {
    control.value = task.status;
    return fail(error);
  }
  showTasks(location.hash.slice(1));
  notify(`任务状态已保存为「${status}」`);
}
const back = '<a href="#tasks">‹ 返回任务列表</a>';
const fail = e => notify(e.name === 'QuotaExceededError' ? '空间不足，未保存。请先备份数据。' : e.message);
let category = '全部', residentOnly = false, query = '';

let activeEditor, selection;
export function leaveEditor() {
  selection?.dispose();
  selection=null;
  if (!activeEditor) return true;
  if (!activeEditor.flush()) {
    history.replaceState(null,'',activeEditor.route);
    return false;
  }
  activeEditor = null;
  return true;
}
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) activeEditor?.flush();
});
window.addEventListener('pagehide',()=>activeEditor?.flush());

export function showTasks(route) {
  selection?.dispose();
  selection=null;
  try {
    const snapshot = readTasks();
    root.onclick = e => {
      const button = e.target.closest('[data-pin]');
      if (button) togglePin(snapshot,button.dataset.pin);
    };
    root.onchange = e => {
      if (e.target.matches('.quick-status')) updateStatus(snapshot, e.target);
    };
    const [,action,id] = route.split('/');
    const t = snapshot.tasks.find(item => item.id === id);
    if (action === 'new') editor(snapshot);
    else if (t && action === 'edit') editor(snapshot,t);
    else if (t) detail(snapshot,t);
    else list(snapshot.tasks,action);
  } catch (e) {
    root.innerHTML = '<h1>任务读取失败</h1><p>原数据未覆盖。请检查浏览器存储或从设置恢复任务备份。</p>';
    fail(e);
  }
}

const categoriesOf = t => t.categories ?? [t.category || '数据'];

function taskMeta(t) {
  const pin = t.publishedAt && !t.archived ? `<button class="task-pin" data-pin="${t.id}" aria-pressed="${t.pinned}" aria-label="${t.pinned?'取消置顶':'置顶'}：${label(t)}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10l-2 3v5l4 4H5l4-4V6zM12 15v7"/></svg>${t.pinned?'取消置顶':'置顶'}</button>` : '';
  return `<div class="row task-meta">${categoriesOf(t).map(c=>`<span class="task-category">${c}</span>`).join('')}
    ${t.resident?'<span class="resident-tag">常驻</span>':''}${pin}${badge(t)}</div>`;
}

function taskCard(t) {
  return `<article class="card task-row" data-task-id="${t.id}" data-pinned="${t.pinned && !t.archived}">
    ${t.publishedAt && !t.archived ? `<button type="button" class="pick-task" data-pick="${t.id}" aria-label="选择任务：${label(t)}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M4 12h7M4 18h5m3-2 3 3 6-8"/></svg></button>` : ''}
    <h2><a href="#tasks/view/${t.id}">${label(t)}</a></h2>
    ${taskMeta(t)}
    <small>${t.publishedAt?'发布':'修改'}于 ${date(t.publishedAt || t.updatedAt)}</small>
    ${t.start || t.end ? `<div class="row task-dates">${t.start?'<span>开始 '+minute(t.start)+'</span>':''}${t.end?'<span>截止 '+minute(t.end)+'</span>':''}</div>`:''}
    ${t.post?`<a class="task-post" href="${esc(t.post)}" target="_blank" rel="noreferrer">打开原帖 ↗</a>`:''}
  </article>`;
}

function togglePin(snapshot,id) {
  const task = snapshot.tasks.find(t => t.id === id);
  if (!task?.publishedAt || task.archived) return;
  try {
    saveTasks(snapshot,snapshot.tasks.map(t => t===task ? {...t,pinned:!t.pinned} : t));
    showTasks(location.hash.slice(1));
    notify(task.pinned?'已取消置顶':'任务已置顶');
  } catch (error) { fail(error); }
}

function list(tasks, page) {
  const archive = page === 'archive';
  const drafts = page === 'drafts';
  const home = !archive && !drafts;
  const title = archive ? '历史归档' : drafts ? '草稿' : '微博任务中心';
  root.innerHTML = `${home?'':back}
    <div class="task-title"><h1>${title}</h1>
      ${home?`<div class="task-shortcuts"><a href="#tasks/drafts">草稿</a><a href="#tasks/archive">历史归档</a></div>
      <a class="button primary" href="#tasks/new">＋ 新建任务</a>`:''}
    </div>
    <input type="search" id="task-query" placeholder="搜索任务名称" aria-label="搜索任务名称" value="${esc(query)}">
    <div class="row filters" role="group" aria-label="工作分类与常驻">
      ${['全部',...taskCategories].map(v=>`<button data-category="${v}" aria-pressed="${category===v}">${v}</button>`).join('')}
      <button id="resident-filter" aria-pressed="${residentOnly}">常驻</button>
    </div>
    <div id="task-results" aria-live="polite"></div>
    ${home?`<div id="batch-actions" hidden>
      <span id="picked-count" aria-live="polite"></span>
      <button id="pick-visible">全选</button>
      <button id="combine-tasks" class="primary">生成合并通知</button>
      <button id="finish-tasks">一起结束</button>
      <button id="cancel-pick">取消选择</button>
    </div>`:''}`;
  if(home) selection=setupSelection(()=>showTasks(location.hash.slice(1)));
  function draw() {
    const rows = tasks.filter(t =>
      (drafts ? !t.publishedAt : t.publishedAt && t.archived === archive) &&
      (category==='全部' || categoriesOf(t).includes(category)) && (!residentOnly || t.resident) &&
      t.title.toLowerCase().includes(query.trim().toLowerCase()));
    rows.sort(taskOrder);
    const html = home ? ['进行中','待开始','已结束'].map(status=>{
      const group = rows.filter(t=>t.status===status);
      return group.length ? `<section data-group="${status}"><h3>${status} · ${group.length}</h3>${group.map(taskCard).join('')}</section>` : '';
    }).join('') : rows.map(taskCard).join('');
    $('task-results').innerHTML = html || '<p class="card">暂无符合条件的任务</p>';
    selection?.sync();
  }
  const filters = root.querySelectorAll('[data-category]');
  filters.forEach(button=>button.onclick=()=>{
    category = button.dataset.category;
    filters.forEach(b=>b.setAttribute('aria-pressed',b===button));
    draw();
  });
  $('resident-filter').onclick = e => {
    residentOnly = !residentOnly;
    e.currentTarget.setAttribute('aria-pressed',residentOnly);
    draw();
  };
  $('task-query').oninput = e => {query=e.target.value;draw();};
  draw();
}

function listRoute(t) {
  return t.archived ? 'tasks/archive' : t.publishedAt ? 'tasks' : 'tasks/drafts';
}

function detail(snapshot,t) {
  root.innerHTML = `<a href="#${listRoute(t)}">‹ 返回任务列表</a><article class="card">
    <div class="heading"><h1>${label(t)}</h1>${taskMeta(t)}</div>
    <p>发布时间　${date(t.publishedAt)}<br>开始时间　${minute(t.start)}<br>截止时间　${minute(t.end)}</p>
    ${t.post?`<a class="button quiet" href="${esc(t.post)}" target="_blank" rel="noreferrer">打开原帖 ↗</a>`:''}
    <button class="primary" id="generate-notice">生成通知</button>
    ${t.links.length?`<div class="heading"><h2>相关链接 · ${t.links.length}</h2><button id="copy-links">复制全部链接</button></div>
    ${t.links.map((l,i)=>`<div class="task-link"><a href="${esc(l.url)}" rel="noreferrer" target="_blank">${esc(l.label||'链接 '+(i+1))} ↗<br>${esc(l.url)}</a><button data-copy="${i}">复制</button></div>`).join('')}`:''}
    ${t.note?`<h3>管理员备注</h3><pre>${esc(t.note)}</pre>`:''}
    <p>最后修改　${date(t.updatedAt)}</p>
    <div class="row"><a class="button primary" href="#tasks/edit/${t.id}">编辑</a>
    ${t.publishedAt?`<button id="archive-task">${t.archived?'恢复任务':'归档任务'}</button>`:''}
    <button id="delete-task" class="danger">删除任务</button></div></article>`;
  $('generate-notice').onclick = () => openNotices(snapshot,t);
  if (t.links.length) $('copy-links').onclick = () => copy(t.links.map(l=>l.url).join('\n'));
  root.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>copy(t.links[b.dataset.copy].url));
  function change(remove) {
    try {
      const rows = remove ? snapshot.tasks.filter(item=>item.id!==t.id && item.sourceId!==t.id)
        : snapshot.tasks.map(item=>item===t ? {...t, archived:!t.archived} : item);
      saveTasks(snapshot,rows);
      location.hash = remove ? listRoute(t) : t.archived ? 'tasks' : 'tasks/archive';
    } catch(e) { fail(e); }
  }
  if (t.publishedAt) $('archive-task').onclick=()=>change(false);
  $('delete-task').onclick=()=>{if(confirm('确定永久删除「'+(t.title||'未命名草稿')+'」？此操作无法撤销。')) change(true);};
}

function editor(snapshot, original) {
  const source = original?.sourceId ? snapshot.tasks.find(x=>x.id===original.sourceId) :
    original?.publishedAt ? original : null;
  const saved = source ? snapshot.tasks.find(x=>x.sourceId===source.id) : original;
  const t = {...(saved || source || {links:[],status:'进行中'})};
  if (saved?.pending) {
    const {post,end,links} = saved.pending;
    Object.assign(t,{post,end,links:links ?? saved.links});
  }
  if (source) {
    t.archived = source.archived;
    if (source.archived || saved?.sourceStatus===t.status) t.status = source.status;
  }
  const draftId = saved?.id || crypto.randomUUID();
  const createdAt = saved?.createdAt || new Date().toISOString();
  root.innerHTML=`${back}<form id="task-editor" class="card">
    <h1>${t.id?'编辑':'新建'}任务</h1>
    <p>发布时请填写任务名称。</p>
    <small id="autosave" role="status">${saved?(source?'已恢复修改稿，保存修改后更新原任务':'已恢复草稿'):source?'自动保存修改稿，确认保存后更新原任务':'输入后自动保存草稿'}</small>
    <label>任务名称 *<input name="title" required></label>
    <div>工作分类（可多选）</div>
    <div class="row filters" role="group" aria-label="工作分类">
      ${taskCategories.map(c=>`<button type="button" data-work="${c}" aria-pressed="${categoriesOf(t).includes(c)}">${c}</button>`).join('')}
    </div>
    <label class="check resident-switch">常驻任务<input type="checkbox" role="switch" name="resident" ${t.resident?'checked':''}></label>
    <label>原帖链接<input type="url" name="post" placeholder="https://"></label>
    <label>相关链接<textarea id="batch" rows="3" placeholder="粘贴多行说明和网址，自动识别"></textarea></label>
    <button type="button" id="add-links">识别并添加链接</button>
    <div id="link-editor"></div>
    ${t.archived ? badge(t) : `<label>状态<select name="status">${choices(statuses,t.status)}</select></label>`}
    <div class="row end">${source?'':'<button formnovalidate value="draft">保存草稿</button>'}
    <button class="primary">${source?'保存修改':'发布任务'}</button></div></form>`;
  const form=$('task-editor');
  for (const key of ['title','post']) form.elements.namedItem(key).value=t[key]??'';
  $('batch').value=saved?.pending?.batch || '';
  for (const button of form.querySelectorAll('[data-work]')) button.onclick=()=>{
    button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
    schedule();
  };
  const links=structuredClone(t.links);
  const hint=$('autosave');
  let timer, dirty=false;
  function values() {
    const categories=[...form.querySelectorAll('[data-work][aria-pressed=true]')].map(b=>b.dataset.work);
    const fields={notice:t.notice??'',note:t.note??'',start:t.start??'',end:saved?.end??t.end??'',
      categories,category:categories[0] || '数据',...Object.fromEntries(new FormData(form))};
    fields.resident=form.elements.namedItem('resident').checked;
    fields.status ??= t.status;
    return fields;
  }
  function flush() {
    clearTimeout(timer);
    timer=null;
    if (!dirty) return true;
    const draft={...saved,id:draftId,createdAt,updatedAt:new Date().toISOString(),
      publishedAt:null,archived:false,pinned:false,
      ...draftFields(values(),structuredClone(links),$('batch').value)};
    if (source) Object.assign(draft,{sourceId:source.id,sourceStatus:source.status});
    const tasks=[draft,...snapshot.tasks.filter(row=>row.id!==draftId)];
    try {
      const raw=saveTasks(snapshot,tasks);
      snapshot={...snapshot,raw,tasks};
      dirty=false;
      hint.textContent=source?'修改稿已保存，原任务未更新':'草稿已保存';
      return true;
    } catch(error) {
      hint.textContent='草稿未保存，请保留当前页面';
      fail(error);
      return false;
    }
  }
  function schedule() {
    if (!original && location.hash==='#tasks/new') {
      activeEditor.route='#tasks/edit/'+draftId;
      history.replaceState(null,'',activeEditor.route);
    }
    dirty=true;
    if (!timer) hint.textContent='保存中…';
    // Coalesce typing, with a bounded delay even during continuous input.
    timer ??= setTimeout(flush,400);
  }
  activeEditor={flush,route:location.hash};
  form.oninput=schedule;
  form.onchange=schedule;
  function draw() {
    $('link-editor').innerHTML=links.map((l,i)=>`<div class="link-fields">
      <input aria-label="链接名称 ${i+1}" placeholder="名称或备注" value="${esc(l.label)}">
      <input aria-label="网址 ${i+1}" value="${esc(l.url)}">
      <div class="row"><button type="button" ${i?'':'disabled'}>上移</button>
      <button type="button" ${i===links.length-1?'disabled':''}>下移</button><button type="button">移除</button></div></div>`).join('');
    root.querySelectorAll('.link-fields').forEach((row,i)=>{
      const [name,url]=row.querySelectorAll('input');
      name.oninput=()=>links[i].label=name.value;
      url.oninput=()=>links[i].url=url.value;
      row.querySelectorAll('button').forEach((b,j)=>b.onclick=()=>{
        const [item]=links.splice(i,1);
        if(j<2) links.splice(i+(j?1:-1),0,item);
        draw();
        schedule();
      });
    });
  }
  draw();
  function add() {
    const items=extractLinks($('batch').value);
    if (!items.length) {notify('未识别到 http 或 https 链接');return false;}
    links.push(...items);
    $('batch').value='';
    draw();
    schedule();
    return true;
  }
  $('add-links').onclick=add;
  $('batch').oninput=e=>{if(e.inputType==='insertFromPaste' && extractLinks(e.target.value).length) add();};
  form.onsubmit=e=>{
    e.preventDefault();
    if (e.submitter?.value==='draft') {
      if (extractLinks($('batch').value).length) add();
      dirty=true;
      if (flush()) {
        residentOnly=false;
        category='全部';
        query='';
        location.hash='tasks/view/'+draftId;
      }
      return;
    }
    const fields=values();
    if (!fields.title.trim()) return notify('请填写任务名称');
    if ($('batch').value.trim() && !add()) return;
    const now=new Date().toISOString();
    const item={id:draftId,createdAt,archived:false,pinned:false,...(source || saved),...fields,links,
      publishedAt:source?.publishedAt || now,updatedAt:now};
    delete item.pending;
    try {
      saveTasks(snapshot,[item,...snapshot.tasks.filter(row=>row.id!==item.id && row.id!==draftId)]);
      clearTimeout(timer);
      dirty=false;
      activeEditor=null;
      residentOnly=false;
      category='全部';
      query='';
      location.hash='tasks/view/'+item.id;
    } catch(err) {fail(err);}
  };
}

$('task-export').onclick=()=>{
  try {download('tasks-'+Date.now()+'.json',serialize(readTasks()),'application/json');}
  catch(e){fail(e);}
};
$('task-import').onclick=()=>$('task-file').click();
$('task-file').onchange=async e=>{
  const file=e.target.files[0];
  e.target.value='';
  if (!file) return;
  try {
    const raw=localStorage.getItem(taskKey);
    const {tasks,notices}=parseTaskBackup(await file.text());
    const snapshot={raw,notices:notices ?? (raw===null ? undefined : JSON.parse(raw).notices)};
    if (!confirm('用备份中的 '+tasks.length+' 条记录覆盖全部任务和草稿？'+(notices?'通知模板也将替换。':'保留现有通知模板。')+'请先导出现有任务。')) return;
    saveTasks(snapshot,tasks);
    notify('任务已恢复');
  } catch(err){fail(err);}
};
