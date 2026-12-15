import { switchCategory, workCategories } from './categories.js';
import { isRid, parseLink } from './links.js';
import { blankTemplate, numbering, separators } from './templates.js';

export const KEY = 'weibo-comment-links:data';
export const VERSION = 2;
export const themes = { system: '跟随系统', light: '浅色', dark: '深色' };

export function freshState() {
  return { version: VERSION, categories: [], templates: [], settings: {
    category: null, template: null, defaultTemplate: null, theme: 'system', lastBackup: null
  }, undo: null };
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const nullable = value => value === null || string(value);
const fields = (item, names) => names.every(name => string(item[name]));
const unique = values => new Set(values).size === values.length;
const belongs = (id, items) => id === null || items.some(item => item?.id === id);
const validRecord = record => object(record) && isRid(record.rid) &&
  fields(record, ['source', 'note']) && parseLink(record.source) === record.rid;
const onlyFields = (item, names) => Object.fromEntries(names.map(name => [name, item[name]]));
const categoryFields = ['id', 'name', 'url', 'note', 'archived', 'ended', 'pinned',
  'publishedAt', 'createdAt', 'updatedAt', 'templateId'];

function validTime(value) {
  return value === null || (string(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value);
}

function validCategoryMeta(item, templates) {
  const date = item.publishedAt;
  const stamp = date + ':00.000Z';
  return (date === '' || (string(date) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(date) && validTime(stamp))) &&
    validTime(item.createdAt) && validTime(item.updatedAt) && belongs(item.templateId, templates) &&
    ['archived', 'ended', 'pinned'].every(key => typeof item[key] === 'boolean');
}
const recordFields = ['rid', 'source', 'note'];
const templateFields = Object.keys(blankTemplate('', 'validation'));

export function safeWebUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function migrate(data) {
  if (!object(data)) throw new Error('备份格式无效。');
  switch (data.version) {
    case 0:
      return migrate({ ...data, version: 1, settings: { ...freshState().settings, ...data.settings }, undo: null });
    case 1:
      if (!Array.isArray(data.categories) || !object(data.settings)) throw new Error('旧版备份格式无效。');
      return {
        ...data, version: VERSION,
        categories: data.categories.map(item => ({
          ...item, publishedAt: '', createdAt: null, updatedAt: null, ended: false,
          pinned: false, templateId: data.settings.template
        }))
      };
    case VERSION:
      return data;
    default:
      throw new Error('不支持此数据版本。请先更新应用。');
  }
}

export function validate(raw) {
  const data = migrate(raw);
  const { categories, templates, settings, undo } = data;
  const invalid = () => { throw new Error('备份包含无效分类、链接、模板或设置。'); };
  if (!Array.isArray(categories) || !Array.isArray(templates) || !object(settings)) invalid();
  if (!categories.every(item => object(item) && fields(item, categoryFields.slice(0, 4)) &&
      item.id && item.name.trim() && (!item.url || safeWebUrl(item.url)) && validCategoryMeta(item, templates) &&
      Array.isArray(item.records) && item.records.every(validRecord) &&
      unique(item.records.map(record => record.rid))) || !unique(categories.map(item => item.id))) invalid();
  if (!templates.every(item => object(item) && fields(item, templateFields) && item.id &&
      item.name.trim() && item.row.trim() && Object.hasOwn(numbering, item.numbering) &&
      Object.hasOwn(separators, item.separator)) || !unique(templates.map(item => item.id))) invalid();
  if (!Object.hasOwn(themes, settings.theme) || !nullable(settings.lastBackup) ||
      (settings.lastBackup !== null && !Number.isFinite(Date.parse(settings.lastBackup))) ||
      !belongs(settings.category, categories) || !belongs(settings.template, templates) ||
      !belongs(settings.defaultTemplate, templates)) invalid();
  if (undo != null && (!object(undo) || !string(undo.category) || !belongs(undo.category, categories) ||
      !Array.isArray(undo.rids) || !undo.rids.every(isRid) || !unique(undo.rids))) invalid();
  return {
    version: VERSION,
    categories: categories.map(item => ({
      ...onlyFields(item, categoryFields), records: item.records.map(record => onlyFields(record, recordFields))
    })),
    templates: templates.map(item => onlyFields(item, templateFields)),
    settings: onlyFields(settings, Object.keys(freshState().settings)),
    undo: undo == null ? null : { category: undo.category, rids: [...undo.rids] }
  };
}

export function mergeBackup(current, backup, keepConflicts = false) {
  const next = structuredClone(current);
  const categories = new Map(next.categories.map(item => [item.id, item]));
  const owners = new Map();
  const track = (rid, id) => {
    if (!owners.has(rid)) owners.set(rid, new Set());
    owners.get(rid).add(id);
  };
  for (const item of next.categories) for (const { rid } of item.records) track(rid, item.id);
  let duplicates = 0, conflicts = 0, added = 0;
  const now = new Date().toISOString();
  for (const item of backup.categories) {
    let target = categories.get(item.id);
    const existing = Boolean(target);
    if (!target) {
      target = { ...item, records: [] };
      next.categories.push(target);
      categories.set(item.id, target);
    }
    const seen = new Set(target.records.map(record => record.rid));
    for (const record of item.records) {
      if (seen.has(record.rid)) { duplicates++; continue; }
      if ([...(owners.get(record.rid) ?? [])].some(id => id !== item.id)) {
        conflicts++;
        if (!keepConflicts) continue;
      }
      if (existing) target.updatedAt = now;
      target.records.push({ ...record });
      seen.add(record.rid);
      track(record.rid, item.id);
      added++;
    }
  }
  const templateIds = new Set(next.templates.map(item => item.id));
  next.templates.push(...backup.templates.filter(item => !templateIds.has(item.id)).map(item => ({ ...item })));
  next.settings.defaultTemplate ??= backup.settings.defaultTemplate;
  if (!next.settings.category) switchCategory(next, workCategories(next.categories)[0]?.id ?? null);
  return { next, duplicates, conflicts, added };
}

const LEGACY_KEY = KEY + ':before-v2';

export function loadState() {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return { raw, state: freshState() };
  const stored = JSON.parse(raw);
  const state = validate(stored);
  // Save the original JSON before the first schema upgrade. Never overwrite it on startup.
  if (stored.version < VERSION && localStorage.getItem(LEGACY_KEY) === null) {
    try { localStorage.setItem(LEGACY_KEY, raw); }
    catch { return { raw, state, backupFailed: true }; }
  }
  return { raw, state };
}

export function legacyBackup() {
  return localStorage.getItem(LEGACY_KEY);
}

export function removeLegacyBackup() {
  localStorage.removeItem(LEGACY_KEY);
}

// An atomic key write preserves the last complete state if quota is exceeded.
export function saveState(state, expectedRaw) {
  if (localStorage.getItem(KEY) !== expectedRaw) throw new Error('其他页面已修改数据。请刷新后重试。');
  const raw = JSON.stringify(state);
  try {
    localStorage.setItem(KEY, raw);
  } catch (error) {
    if (error.name === 'QuotaExceededError') throw new Error('本地空间不足，修改未保存。请到设置导出 JSON 备份。');
    throw error;
  }
  return raw;
}
