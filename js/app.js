import { showTasks, leaveEditor } from './tasks.js';
import { setupPaste, linkRow, rowPositions, parseLink, scanLinks, directLink } from './links.js';
import { newCategory, planImport, displayTime, statusOf,
  listCategories, workCategories, switchCategory } from './categories.js';
import { openGroups, spacing } from './notices.js';
import { linkText, originalPost } from './compose.js';
import { KEY, legacyBackup, removeLegacyBackup, freshState, loadState, saveState, validate, mergeBackup, safeWebUrl } from './storage.js';
import { $, esc, options, field, dialog, notify, copy, download, keepScroll } from './ui.js';
import { initPwa, applyUpdate, checkUpdate, installApp } from './pwa.js';

let state, raw, storageError, report;
try {
  const loaded = loadState();
  ({ state, raw } = loaded);
  if (loaded.backupFailed) notify('本地空间不足，无法自动留存旧版副本，请先导出 JSON 备份。');
} catch (error) {
  state = freshState();
  storageError = '无法读取本地数据。原数据已保留。请检查浏览器存储，或使用有效备份覆盖恢复。' +
    '（' + error.message + '）';
  try { raw = localStorage.getItem(KEY); } catch { raw = undefined; }
}

const selected = new Set();
const findCategory = id => state.categories.find(item => item.id === id);
const active = () => findCategory(state.settings.category);
const selectedFor = category => category?.records.filter(item => selected.has(category.id + ':' + item.rid)) ?? [];
const outputRecords = () => active()?.records ?? [];
const asText = records => records.map(record => directLink(record.rid)).join('\n');
const fileDate = () => new Date().toISOString().slice(0, 10);

function commit(change, replace = false, redraw = true) {
  if (storageError && !replace) throw new Error(storageError);
  const next = structuredClone(state);
  change(next);
  raw = saveState(next, raw);
  state = next;
  storageError = null;
  if (redraw) render();
}

function editCategory(id, change, redraw = true) {
  commit(data => {
    const category = data.categories.find(item => item.id === id);
    if (!category) throw new Error('贴文已不存在。');
    change(category, data);
    category.updatedAt = new Date().toISOString();
  }, false, redraw);
}

const actionButton = (name, label, id = '', extra = '') =>
  '<button type="button" data-action="' + name + '" data-id="' + esc(id) + '" ' + extra + '>' + label + '</button>';
const empty = message => '<p class="empty-message">' + message + '</p>';

function navigate() {
  if (!leaveEditor()) return;
  const name = location.hash.slice(1);
  const screen = ['work', 'categories', 'templates'].includes(name) ? 'work' :
    name === 'settings' ? 'settings' : 'tasks';
  if (screen === 'tasks') showTasks(name);
  document.querySelectorAll('.screen').forEach(section => { section.hidden = section.id !== screen; });
  document.querySelectorAll('[data-screen]').forEach(link => {
    if (link.dataset.screen === screen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

function renderReport() {
  const node = $('import-report');
  $('undo').hidden = !state.undo || state.undo.category !== active()?.id;
  if (!report || report.id !== active()?.id) { node.replaceChildren(); return; }
  const { scan, added, duplicates } = report;
  node.innerHTML = '<p>本次识别 <strong>' + scan.found.length + '</strong> · 新增 <strong>' + added +
    '</strong> · 重复 ' + duplicates + ' · 无效 ' + scan.invalid.length + '</p>' +
    (scan.invalid.length ? '<details open><summary>查看无效内容</summary><ul>' +
      scan.invalid.map(item => '<li>第 ' + item.line + ' 行：' + esc(item.value) + '</li>').join('') +
      '</ul></details>' : '');
}

// Previews are session-only. A changed source invalidates only its own edit.
const previews = new Map();
const pendingImports = new Map();
let displayedPost;
let displayedMetadata;
function generateDraft() {
  saveOriginalUrl();
  const {id,name,url,records}=active();
  const links=records.map(r=>({url:directLink(r.rid)}));
  const edits=previews.get(id) ?? new Map();
  previews.set(id,edits);
  openGroups([{title:name,post:originalPost(url),links}],edits);
}
function chooseExport() {
  saveOriginalUrl();
  const seen = new Set();
  const sorted = [...state.categories].sort((a,b)=>
    (Date.parse(b.updatedAt ?? b.createdAt) || 0) - (Date.parse(a.updatedAt ?? a.createdAt) || 0));
  const categories = sorted.filter(item => {
    const url = originalPost(item.url);
    if (!url || !item.records.length) return true;
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
  const current = active();
  const currentUrl = current && originalPost(current.url);
  const selectedPost = currentUrl && current.records.length
    ? categories.find(item => item.records.length && originalPost(item.url) === currentUrl)
    : current;
  if (!categories.some(c=>c.records.length)) return notify('暂无可导出的评论链接。');
  const choices=categories.map((c,i)=>`<label class="check"><input type="checkbox" value="${i}"
    ${c.id===selectedPost?.id && c.records.length?'checked':''} ${c.records.length?'':'disabled'}>
    <span>${esc(c.name)}${c.archived?'（已归档）':''} · ${c.records.length} 条</span></label>`).join('');
  dialog('选择要导出的贴文',`<div class="row"><button type="button" id="groups-all">全选</button>
    <button type="button" id="groups-none">清空选择</button></div><div id="groups-list">${choices}</div>`,
    [{label:'导出选中内容',run(){
      const selected=[...$('groups-list').querySelectorAll('input:checked')].map(input=>categories[input.value]);
      if (!selected.length) throw Error('请选择要导出的贴文。');
      queueMicrotask(()=>showExportGroups(selected));
    }}]);
  const toggle=checked=>$('groups-list').querySelectorAll('input:enabled').forEach(box=>box.checked=checked);
  $('groups-all').onclick=()=>toggle(true);
  $('groups-none').onclick=()=>toggle(false);
}

function showExportGroups(categories) {
  dialog('分组导出', '<div id="export-groups"></div>', []);
  const root = $('export-groups');
  const spaced = spacing(true);
  for (const category of categories) {
    const section = document.createElement('section');
    section.innerHTML = `<h2>${esc(category.name)}</h2>
      <textarea aria-label="通知正文" rows="5" readonly></textarea>
      <div class="row"><button type="button" class="primary">复制本组</button>
      <small role="status"></small></div>`;
    const text = [category.name, linkText(originalPost(category.url),
      category.records.map(record => directLink(record.rid)), spaced)].join('\n') + '\n\n';
    const area = section.querySelector('textarea');
    area.value = text;
    const copyButton = section.querySelector('button');
    const status = section.querySelector('[role=status]');
    copyButton.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = '已复制本组';
      } catch {
        area.focus();
        area.select();
        status.textContent = '已选中本组通知，请手动复制';
      }
    };
    root.append(section);
  }
  root.querySelector('button')?.focus();
}

setupPaste($('import-text'));
let positionsFor = rowPositions();
function renderLinks(category) {
  if (category?.id !== displayedPost) positionsFor = rowPositions();
  const positions = positionsFor((category?.records ?? []).map(record => record.rid));
  const root=$('work-links');
  root.hidden=!category?.records.length;
  root.replaceChildren(...(category?.records ?? []).map((record,i)=>{
    const row=linkRow(positions.get(record.rid)), input=row.querySelector('input');
    input.value=record.source;
    let saved=record;
    input.oninput=event=>{
      const value=input.value.trim(), rid=parseLink(value);
      if (!rid || value===saved.source) return;
      const duplicate=active().records.some((r,j)=>j!==i && r.rid===rid);
      if (duplicate && event.inputType==='insertText' && event.data?.length===1) return;
      save();
    };
    input.onchange=save;
    function save() {
      if (!input.isConnected) return;
      const source=input.value.trim(), rid=parseLink(source);
      if (!rid) {
        input.value=saved.source;
        return notify('请输入有效的举报页或评论直达链接，已保留原链接。');
      }
      try {
        if (source===saved.source) return;
        const redraw=active().records.some((r,j)=>j!==i && r.rid===rid);
        editCategory(category.id,(item,data)=>{
          const duplicate=item.records.findIndex(r=>r.rid===rid);
          const keep=duplicate<0 || duplicate>=i;
          if (keep) Object.assign(item.records[i],{source,rid});
          if (duplicate>=0 && duplicate!==i) item.records.splice(Math.max(i,duplicate),1);
          if (data.undo?.category===item.id) {
            const batch=new Set(data.undo.rids);
            if (duplicate>i) batch.delete(rid);
            if (batch.delete(saved.rid) && keep) batch.add(rid);
            data.undo.rids=[...batch];
            if (!batch.size) data.undo=null;
          }
        },redraw);
        if (!redraw) {
          positions.set(rid, positions.get(saved.rid));
          if (saved.rid !== rid) positions.delete(saved.rid);
          saved=active().records[i];
        }
      } catch(error) { notify(error.message); }
    }
    row.querySelector('button').onclick=()=>{
      try { keepScroll(() => removeRecords(category.id,new Set([saved.rid]))); }
      catch(error) { notify(error.message); }
    };
    return row;
  }));
}

function renderWork() {
  const current = active();
  renderPostActions(current);
  renderLinks(current);
  $('import-section').hidden = !!current?.archived;
  const metadata = JSON.stringify([current?.id, current?.name, current?.url]);
  if (metadata !== displayedMetadata) {
    displayedMetadata = metadata;
    $('post-name').value = current?.name ?? '';
    $('post-url').value = current?.url ?? '';
  }
  updatePostSubmit();
  if (current?.id !== displayedPost) {
    selected.clear();
    $('record-search').value = '';
    pendingImports.set(displayedPost, $('import-text').value);
    displayedPost = current?.id;
    $('import-text').value = pendingImports.get(displayedPost) ?? '';
  }
  $('current-category').innerHTML = options([
    ['', '新贴文'], ...listCategories(state.categories).map(item =>
      [item.id, (item.pinned ? '置顶 · ' : '') + item.name + (item.archived ? '（已归档）' : item.ended ? '（已结束）' : '')])
  ], current?.id ?? '');
  $('current-count').textContent = (current?.records.length ?? 0) + ' 条链接';
  const records = outputRecords();
  $('copy-draft').disabled = !records.length;
  $('copy-preview-links').disabled = !records.length;
  renderReport();
}

function renderPostActions(item) {
  const node = $('post-actions');
  if (!item) { node.replaceChildren(); return; }
  const link = safeWebUrl(item.url);
  node.innerHTML = actionButton('category-delete', '删除', item.id, 'class="danger"') +
    '<details><summary>更多</summary><div class="post-info">' +
    '<span class="pill">' + statusOf(item) + '</span>' +
    (item.pinned ? '<span class="pin">置顶</span>' : '') +
    '<div class="row">' +
    (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">打开原微博</a>' : '') +
    '</div>' +
    '<small>创建时间 ' + displayTime(item.createdAt) + '</small>' +
    '<small>最后修改 ' + displayTime(item.updatedAt) + '</small><div class="row">' +
    (link ? actionButton('copy-original', '复制原微博链接', item.id) : '') +
    actionButton('pin', item.pinned ? '取消置顶' : '置顶', item.id) +
    (!item.archived ? actionButton('toggle-ended', item.ended ? '重新开始' : '标记结束', item.id) : '') +
    actionButton('archive', item.archived ? '恢复' : '归档', item.id) +
    '</div></div></details>';
}

function matchingRecords(category = active()) {
  const query = $('record-search').value.trim().toLowerCase();
  return category?.records.filter(record =>
    [record.rid, record.note, record.source].some(value => value.toLowerCase().includes(query))) ?? [];
}

function renderRecords() {
  const category = active();
  $('records-title').closest('section').hidden = !category?.records.length;
  const matches = matchingRecords(category);
  const chosen = selectedFor(category);
  const visibleCount = matches.filter(record => selected.has(category.id + ':' + record.rid)).length;
  $('select-visible').checked = matches.length > 0 && visibleCount === matches.length;
  $('select-visible').indeterminate = visibleCount > 0 && visibleCount < matches.length;
  $('select-visible').disabled = matches.length === 0;
  $('selection-count').textContent = '已选 ' + chosen.length + ' 条';
  $('copy-all').disabled = !category?.records.length;
  $('copy-selected').disabled = $('delete-selected').disabled = !chosen.length;
  $('records').innerHTML = matches.map(record => {
    const { rid, source, note } = record;
    const checked = selected.has(category.id + ':' + rid) ? ' checked' : '';
    return '<article class="item"><div class="record-head"><label class="check"><input type="checkbox" data-rid="' +
      rid + '" aria-label="选择 RID ' + rid + '"' + checked + '></label><strong class="record-id">RID ' +
      rid + '</strong></div>' + (note ? '<p>' + esc(note) + '</p>' : '') +
      '<details><summary>查看原始链接</summary><a class="source" href="' + esc(source) +
      '" target="_blank" rel="noopener noreferrer">' + esc(source) + '</a></details><div class="row">' +
      actionButton('copy-one', '复制', rid) +
      '<a class="button" href="' + directLink(rid) + '" target="_blank" rel="noopener noreferrer">打开</a>' +
      actionButton('note', note ? '编辑备注' : '加备注', rid) +
      actionButton('delete-one', '删除链接', rid, 'class="danger"') + '</div></article>';
  }).join('') || empty(category?.records.length ? '没有匹配的链接。' : '此处还没有链接。');
}

function render() {
  document.documentElement.dataset.theme = state.settings.theme;
  $('theme').value = state.settings.theme;
  $('backup-date').textContent = '最近备份：' + (state.settings.lastBackup
    ? new Date(state.settings.lastBackup).toLocaleString('zh-CN') : '尚未备份');
  renderWork();
  // 评论明细暂时停用，导入、预览和备份仍使用完整记录。
}

function selectCategory(id) {
  commit(data => switchCategory(data, id || null));
}

function postFields() {
  const name = $('post-name').value.trim(), url = $('post-url').value.trim();
  if (!name) throw new Error('请输入贴文名称。');
  if (url && !safeWebUrl(url)) throw new Error('请输入 HTTP 或 HTTPS 原微博链接。');
  return { name, url };
}

function savePost(category, fields, change = () => {}) {
  if (category) {
    editCategory(category.id, (item, data) => {
      Object.assign(item, fields);
      change(item, data);
    });
  } else {
    const item = newCategory(fields.name, fields.url);
    commit(data => {
      change(item, data);
      data.categories.push(item);
      switchCategory(data, item.id);
    }, false, false);
    pendingImports.set(item.id, $('import-text').value);
    render();
    pendingImports.delete(undefined);
  }
}

function confirmAction(title, message, label, run, destructive = true) {
  dialog(title, '<p>' + esc(message) + '</p>', [{ label, tone: destructive ? 'danger' : 'primary', run }]);
}

function importLinks(event) {
  event.preventDefault();
  const category = active();
  if (category?.archived) return;
  const scan = scanLinks($('import-text').value);
  if (!scan.found.length && !scan.invalid.length) return notify('请先粘贴要导入的内容。');
  const { records, duplicates } = planImport(category ?? { records: [] }, scan.found);
  if (records.length || (category && scan.found.length)) {
    const fields = postFields();
    if (records.length || fields.name !== category.name || fields.url !== category.url) {
      savePost(category, fields, (item, data) => {
        if (!records.length) return;
        item.records.push(...records);
        data.undo = { category: item.id, rids: records.map(record => record.rid) };
      });
    }
  }
  report = { id: active()?.id, scan, added: records.length, duplicates };
  if (scan.found.length) $('import-text').value = '';
  renderReport();
  notify(records.length ? '已导入 ' + records.length + ' 条链接。' : '本次没有新增链接，请查看导入结果。');
}

function removeRecords(id, rids) {
  editCategory(id, (category, data) => {
    category.records = category.records.filter(record => !rids.has(record.rid));
    if (data.undo?.category === id) {
      data.undo.rids = data.undo.rids.filter(rid => !rids.has(rid));
      if (!data.undo.rids.length) data.undo = null;
    }
  });
  for (const rid of rids) selected.delete(id + ':' + rid);
  notify('已删除 ' + rids.size + ' 条链接。');
}

function restoreBackup(backup) {
  const initial = mergeBackup(state, backup);
  const actions = [];
  if (!storageError) actions.push({
    label: '合并导入',
    run() { applyMerge(initial); }
  });
  actions.push({
    label: '覆盖恢复', tone: 'danger', run() {
      // Let the first dialog close before opening the destructive confirmation.
      queueMicrotask(() => confirmAction('确认覆盖全部数据',
        '当前浏览器的助手中的贴文、链接、旧版模板和设置将被备份文件替换。', '确认覆盖', () => replaceState(backup)));
    }
  });
  const total = backup.categories.reduce((count, item) => count + item.records.length, 0);
  dialog('选择恢复方式', '<p>文件已验证：' + backup.categories.length + ' 条贴文、' + total + ' 条链接、' +
    backup.templates.length + ' 个旧版模板。</p>' +
    '<p>合并保留已有贴文信息和旧版模板，仅在同一贴文内去重。覆盖将替换助手数据。</p>', actions);
}

function applyMerge(result) {
  commit(data => Object.assign(data, result.next));
  notify('合并完成：新增 ' + result.added + ' 条链接，重复 ' + result.duplicates + ' 条。');
}

function replaceState(next) {
  previews.clear();
  pendingImports.clear();
  displayedPost = undefined;
  displayedMetadata = undefined;
  $('import-text').value = '';
  commit(data => Object.assign(data, next), true);
  selected.clear();
  report = null;
  $('record-search').value = '';
  render();
  notify('本地数据已更新。');
}

const actions = {
  'copy-original': id => copy(findCategory(id).url),
  pin: id => editCategory(id, item => { item.pinned = !item.pinned; }),
  'toggle-ended': id => editCategory(id, item => { item.ended = !item.ended; }),
  'category-new': () => {
    if (active()) selectCategory('');
    $('post-form').reset();
    updatePostSubmit();
    $('post-name').focus();
  },
  archive: id => {
    const archived = !findCategory(id).archived;
    editCategory(id, item => { item.archived = archived; });
    notify(archived ? '贴文已归档。' : '贴文已恢复。');
  },
  'category-delete': id => confirmAction('确认删除贴文',
    '将删除「' + findCategory(id).name + '」及其中的 ' + findCategory(id).records.length + ' 条链接。', '确认删除', () => {
      commit(data => {
        data.categories = data.categories.filter(item => item.id !== id);
        if (data.settings.category === id) switchCategory(data, workCategories(data.categories)[0]?.id ?? null);
        if (data.undo?.category === id) data.undo = null;
      });
      previews.delete(id);
      pendingImports.delete(id);
      if (report?.id === id) { report = null; renderReport(); }
      notify('贴文已删除。');
    }),
  'copy-one': rid => copy(directLink(rid)),
  'copy-all': () => copy(asText(active().records)),
  'copy-selected': () => copy(asText(selectedFor(active()))),
  'group-export': chooseExport,
  'copy-preview-links': () => copy(asText(outputRecords())),
  'copy-draft': generateDraft,
  note: rid => {
    const category = active();
    const record = category.records.find(item => item.rid === rid);
    dialog('编辑链接备注', field('note', '备注', record.note, { multiline: true }),
      [{ label: '保存备注', run(values) {
        editCategory(category.id, item => { item.records.find(entry => entry.rid === rid).note = values.note; });
        notify('备注已保存。');
      } }]);
  },
  'delete-one': rid => {
    const id = active().id;
    confirmAction('确认删除链接', '将删除 RID ' + rid + '。', '确认删除', () => {
      const previous=findCategory(id), undo=state.undo;
      const checked=selected.has(id+':'+rid);
      removeRecords(id,new Set([rid]));
      const after=raw;
      const restore=document.createElement('button');
      restore.textContent='撤销';
      restore.onclick=()=>safely(()=>{
        if (raw!==after) return notify('数据已有变更，无法撤销。');
        commit(data=>{
          data.categories[data.categories.findIndex(c=>c.id===id)]=previous;
          data.undo=undo;
        });
        if (checked) { selected.add(id+':'+rid); render(); }
        notify('已恢复删除的链接。');
      });
      $('toast').append(restore);
    });
  },
  'delete-selected': () => {
    const category = active(), rids = new Set(selectedFor(category).map(record => record.rid));
    confirmAction('确认批量删除', '将删除选中的 ' + rids.size + ' 条链接。', '确认删除', () => removeRecords(category.id, rids));
  },
  undo: () => {
    const { category, rids } = state.undo;
    confirmAction('撤销最近一次导入', '将移除「' + findCategory(category).name +
      '」在最近一次成功导入中新增的 ' + rids.length + ' 条链接。', '确认撤销', () => {
      removeRecords(category, new Set(rids));
      report = null;
      renderReport();
      notify('已撤销最近一次导入。');
    });
  },
  'legacy-backup': () => {
    const original = legacyBackup();
    if (!original) throw new Error('没有可下载的旧版备份。');
    download('weibo-backup-v1.0.json', original, 'application/json;charset=utf-8');
    notify('已请求下载升级前的备份。');
  },
  backup: () => {
    if (storageError) throw new Error(storageError);
    const lastBackup = new Date().toISOString();
    download('weibo-backup-' + fileDate() + '.json',
      JSON.stringify({ ...state, settings: { ...state.settings, lastBackup }, undo: null }, null, 2), 'application/json;charset=utf-8');
    try {
      commit(data => { data.settings.lastBackup = lastBackup; });
      notify('已请求下载 JSON 备份。');
    } catch (error) {
      notify('已请求下载，备份时间未保存。' + error.message);
    }
  },
  restore: () => $('backup-file').click(),
  clear: () => confirmAction('确认清除助手数据（保留任务）',
    '此操作会清除贴文、链接、旧版模板与助手设置。请确认你已保存所需的 JSON 备份。', '清除全部数据',
    () => { replaceState(freshState()); removeLegacyBackup(); $('legacy-backup').hidden = true; }),
  install: installApp,
  'check-update': checkUpdate,
  'apply-update': applyUpdate
};

function safely(run) {
  try {
    Promise.resolve(run()).catch(error => notify(error.message));
  } catch (error) {
    notify(error.message);
    render();
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button) safely(() => actions[button.dataset.action](button.dataset.id));
});
function saveOriginalUrl() {
  const current = active();
  if (!current || current.id !== displayedPost) return;
  const url = $('post-url').value.trim();
  if (url === current.url) return;
  if (url && !safeWebUrl(url)) throw new Error('请输入有效的 HTTP 或 HTTPS 原微博链接。');
  editCategory(current.id, item => { item.url = url; }, false);
  displayedMetadata = JSON.stringify([current.id, current.name, url]);
  renderPostActions(active());
}

$('post-url').addEventListener('change', () => safely(saveOriginalUrl));
window.addEventListener('pagehide', () => safely(saveOriginalUrl));

function updatePostSubmit() {
  const current = active();
  const button = $('post-submit');
  button.hidden = !current || $('post-name').value === current.name;
}

$('post-form').addEventListener('input', updatePostSubmit);
$('post-form').addEventListener('submit', event => {
  event.preventDefault();
  safely(() => {
    if ($('post-submit').hidden) return;
    savePost(active(), postFields());
    notify('贴文已保存。');
  });
});
$('import-form').addEventListener('submit', event => safely(() => importLinks(event)));
$('current-category').addEventListener('change', event => safely(() => selectCategory(event.target.value)));
$('theme').addEventListener('change', event => safely(() => {
  commit(data => { data.settings.theme = event.target.value; });
}));
$('record-search').addEventListener('input', renderRecords);
$('select-visible').addEventListener('change', event => {
  const id = active()?.id;
  for (const { rid } of matchingRecords()) {
    const key = id + ':' + rid;
    if (event.target.checked) selected.add(key);
    else selected.delete(key);
  }
  renderRecords();
  renderWork();
});
$('records').addEventListener('change', event => {
  const rid = event.target.dataset.rid;
  if (!rid) return;
  const key = active().id + ':' + rid;
  if (event.target.checked) selected.add(key);
  else selected.delete(key);
  const count = selectedFor(active()).length;
  $('selection-count').textContent = '已选 ' + count + ' 条';
  $('copy-selected').disabled = $('delete-selected').disabled = count === 0;
  const matches = matchingRecords();
  const n = matches.filter(record => selected.has(active().id + ':' + record.rid)).length;
  $('select-visible').checked = matches.length > 0 && n === matches.length;
  $('select-visible').indeterminate = n > 0 && n < matches.length;
  renderWork();
});
$('backup-file').addEventListener('change', event => safely(async () => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  let parsed;
  try { parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
  catch { throw new Error('无法读取 JSON 备份文件。'); }
  restoreBackup(validate(parsed));
}));
window.addEventListener('hashchange', navigate);
window.addEventListener('storage', event => {
  if (event.key === KEY || event.key === null) notify('其他页面已修改本地数据，请刷新此页面。');
});

render();
navigate();
if (storageError) notify(storageError);
else $('legacy-backup').hidden = legacyBackup() === null;
initPwa();
