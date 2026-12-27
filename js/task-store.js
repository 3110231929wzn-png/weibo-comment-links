import { safeWebUrl } from './storage.js';

export const taskCategories = ['数据','反黑','宣传'];
export const statuses = ['待开始', '进行中', '已结束'];
export const taskKey = 'weibo-comment-links:tasks';
const validTime = s => typeof s === 'string' && Number.isFinite(Date.parse(s));
const validDate = s => s === '' || (validTime(s) && new Date(s+'Z').toISOString().slice(0,16) === s && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s));
const web = url => typeof url === 'string' && /^https?:\/\/\S+$/i.test(url) && safeWebUrl(url);

// Keep unfinished input out of clickable URLs and published records.
export function draftFields(fields, links, batch) {
  const {post,end,start} = fields;
  const pending = {batch,post,end};
  if (links.some(l=>!web(l.url))) pending.links = links;
  return {...fields, pending, post:web(post)?post:'',
    links:links.filter(l=>web(l.url)), end:start && end<start?'':end};
}

function validateNotices(library) {
  if (!Array.isArray(library?.items)) throw Error('通知模板备份无效');
  const ids = new Set();
  for (const item of library.items) {
    if (!item || ![item.id,item.name,item.body].every(s=>typeof s==='string' && s.trim()) ||
        ids.has(item.id)) throw Error('通知模板无效或重复');
    ids.add(item.id);
  }
  if (library.defaultId!==null && !ids.has(library.defaultId)) throw Error('默认通知模板不存在');
  return library;
}

export function parseTaskBackup(raw) {
  const data = JSON.parse(raw);
  const ids = new Set();
  if (data?.version !== 1 || !Array.isArray(data.tasks)) throw Error('请选择任务中心的 JSON 备份');
  for (const t of data.tasks) {
    if (!t || typeof t.id !== 'string' || !/^[\da-f-]{36}$/i.test(t.id) || ids.has(t.id) ||
        ![t.title,t.notice,t.note].every(s => typeof s === 'string') ||
        !statuses.includes(t.status) || typeof t.archived !== 'boolean' ||
        !validTime(t.createdAt) || !validTime(t.updatedAt) ||
        (t.publishedAt === null ? t.archived : !validTime(t.publishedAt) || !t.title.trim()))
      throw Error('任务记录无效，请检查名称和备份格式');
    // Optional extensions to version 1. Reading an old snapshot never writes it back.
    if (['日常','未分类'].includes(t.category)) {
      t.legacyCategory = t.category;
      t.category = '数据';
    }
    if (t.category === undefined) t.category = '数据';
    if (t.resident === undefined) t.resident = false;
    if (t.pinned === undefined) t.pinned = false;
    if (t.categories !== undefined && (!Array.isArray(t.categories) ||
        t.categories.some(c=>!taskCategories.includes(c)) || new Set(t.categories).size!==t.categories.length))
      throw Error('工作分类无效');
    if (!taskCategories.includes(t.category) || typeof t.resident !== 'boolean' || typeof t.pinned !== 'boolean')
      throw Error('任务分类、常驻或置顶标记无效');
    if (t.pending !== undefined) {
      const p = t.pending;
      if (t.publishedAt || !p || ![p.batch,p.post,p.end].every(v=>typeof v==='string') ||
          (p.links!==undefined && (!Array.isArray(p.links) || p.links.some(l=>!l || typeof l.label!=='string' || typeof l.url!=='string'))))
        throw Error('草稿输入内容无效');
    }
    ids.add(t.id);
    if (!validDate(t.start) || !validDate(t.end) || (t.start && t.end && t.start > t.end))
      throw Error('请检查时间，截止时间不能早于开始时间');
    if ((t.post !== '' && !web(t.post)) || !Array.isArray(t.links) ||
        t.links.some(l => !l || !web(l.url) || typeof l.label !== 'string'))
      throw Error('请输入完整的 http 或 https 链接');
  }
  const published = new Set(data.tasks.filter(t=>t.publishedAt).map(t=>t.id));
  for (const t of data.tasks) {
    if (t.sourceId === undefined) continue;
    if (t.publishedAt || !published.delete(t.sourceId) || !statuses.includes(t.sourceStatus))
      throw Error('修改稿与原任务不匹配');
  }
  const notices = data.notices===undefined ? undefined : validateNotices(data.notices);
  return {tasks:data.tasks,notices};
}

// Each write is based on the exact snapshot shown to the editor.
export function readTasks() {
  const raw = localStorage.getItem(taskKey);
  const {tasks,notices} = raw===null ? {tasks:[]} : parseTaskBackup(raw);
  return {raw,tasks,notices};
}
export function serialize({tasks,notices}) {
  return JSON.stringify({version: 1, tasks, notices});
}
export function saveTasks(snapshot, tasks, notices=snapshot.notices) {
  const raw = serialize({tasks,notices});
  parseTaskBackup(raw);
  if (localStorage.getItem(taskKey) !== snapshot.raw) throw Error('其他页面已更新任务，请保留编辑内容后刷新');
  localStorage.setItem(taskKey, raw);
  return raw;
}

export function extractLinks(text) {
  return text.split(/\r?\n/).flatMap(line => {
    const pattern = /https?:\/\/[^\s<>"“”【】《》，。；！？、（）]+/gi;
    const label = line.replace(pattern, '').replace(/[\s:：，、。]+$/u,'').trim();
    return (line.match(pattern) || []).map(url => ({url:url.replace(/[.,;!]+$/,''), label}));
  });
}
