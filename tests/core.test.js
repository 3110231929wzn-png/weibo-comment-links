import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { directLink, parseLink, scanLinks } from '../js/links.js';
import { newCategory, planImport, moveRecord, listCategories, workCategories, switchCategory, chooseTemplate } from '../js/categories.js';
import { blankTemplate } from '../js/templates.js';
import { compose } from '../js/compose.js';
import { freshState, validate, mergeBackup, safeWebUrl, saveState, loadState } from '../js/storage.js';

const original = rid => 'https://service.account.weibo.com/reportspamobile?type=2&rid=' + rid;
const record = rid => ({ rid, source: original(rid), note: '' });
const large = '9999999999999999991234567890000000001';

test('converts one link and preserves a long RID exactly', () => {
  assert.equal(parseLink(original(large)), large);
  assert.equal(parseLink(directLink(large)), large);
  assert.ok(directLink(large).endsWith('%26comment_id%3D' + large));
  assert.equal(parseLink(original('00042')), '00042');
});

test('mixed URLs in prose, HTML ampersands, punctuation and original order', () => {
  const scan = scanLinks('说明：' + original('31').replace('&', '&amp;') + '。\n\n[' +
    directLink('24') + '] ' + original('12') + '后接说明\n');
  assert.deepEqual(scan.found.map(item => item.rid), ['31', '24', '12']);
  assert.equal(scan.invalid.length, 0);
});

test('rejects wrong domains, paths, schemes, duplicate parameters and invalid lines', () => {
  for (const value of [
    'https://example.org/?rid=123', original('x91'), original('91') + '&rid=95',
    'https://weibo.cn/sinaurl?goto=' + encodeURIComponent('https://example.org/?comment_id=91'),
    'https://service.account.weibo.com@other.test/reportspamobile?rid=123',
    original('1').replace('reportspamobile', 'wrong')
  ]) assert.equal(parseLink(value), null);
  assert.deepEqual(scanLinks(' \n没链接\nhttps://example.org/a').invalid.map(item => item.line), [2, 3]);
  assert.equal(safeWebUrl('javascript:alert(1)'), '');
});

test('dedupes across batches and formats, surfaces cross-category conflict in order', () => {
  const a = newCategory('甲'), b = newCategory('乙');
  a.records.push({ ...record('1'), note: '已保存' });
  b.records.push(record('2'));
  const { entries, duplicates } = planImport([a, b], a.id,
    scanLinks([directLink('1'), original('2'), directLink('2'), original('3')].join('\n')).found);
  assert.equal(duplicates, 2);
  assert.deepEqual(entries.map(entry => entry.record.rid), ['2', '3']);
  assert.deepEqual(entries[0].conflicts, ['乙']);
  assert.equal(a.records[0].note, '已保存');
});

test('order, count, selected output and renumbering follow supplied records', () => {
  const item = newCategory('测试');
  item.records.push(...['1', '2', '3'].map(record));
  moveRecord(item.records, '3', -1);
  const template = { ...blankTemplate('测试'), title: '{所属微博} {数量}', row: '{序号}{RID}', separator: 'blank' };
  assert.equal(compose(item, template, item.records), '测试 3\n1. 1\n\n2. 3\n\n3. 2');
  item.records.splice(1, 1);
  assert.equal(compose(item, template, item.records), '测试 2\n1. 1\n\n2. 2');
  assert.equal(compose(item, { ...template, numbering: 'custom', prefix: '[', suffix: ']' }, [item.records[1]]), '测试 1\n[1]2');
});

test('custom separators and fallback for circled numbers above 20', () => {
  const template = { ...blankTemplate('测试'), numbering: 'circle', row: '{序号}{RID}',
    separator: 'custom', delimiter: '|\\n' };
  const text = compose(newCategory('分类'), template, Array.from({ length: 21 }, (_, index) => record(String(index + 1))));
  assert.ok(text.startsWith('① 1|\n② 2'));
  assert.ok(text.endsWith('⑳ 20|\n(21) 21'));
});

test('validates JSON, migrates versions and rejects unsafe or damaged records', () => {
  const current = freshState();
  current.categories.push(newCategory('甲', 'https://weibo.com/post'));
  current.categories[0].records.push(record(large));
  assert.deepEqual(validate(JSON.parse(JSON.stringify(current))), current);
  assert.equal(validate({ ...current, version: 0, settings: {} }).settings.theme, 'system');
  assert.throws(() => validate({ ...current, version: 99 }), /不支持/);
  current.categories[0].records[0].source = original('7');
  assert.throws(() => validate(current), /无效/);
});

test('merge preserves existing data and detects overlaps between incoming categories', () => {
  const current = freshState(), backup = freshState();
  const a = newCategory('甲'), b = newCategory('乙'), c = newCategory('丙');
  a.records.push({ ...record('1'), note: '保留' });
  b.records.push(record('1'), record('2'));
  c.records.push(record('2'));
  current.categories.push(a);
  backup.categories.push({ ...a, name: '备份名称', records: [record('1'), record('3')] }, b, c);
  const skipped = mergeBackup(current, backup);
  assert.deepEqual([skipped.added, skipped.duplicates, skipped.conflicts], [2, 1, 2]);
  assert.equal(skipped.next.categories[0].name, '甲');
  assert.equal(skipped.next.categories[0].records[0].note, '保留');
  assert.deepEqual(mergeBackup(current, backup, true).next.categories[2].records.map(item => item.rid), ['2']);
  assert.equal(current.categories.length, 1);
});

test('storage roundtrip and stale writer detection', () => {
  const storage = new Map();
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  const { state, raw } = loadState();
  state.settings.theme = 'dark';
  saveState(state, raw);
  assert.equal(loadState().state.settings.theme, 'dark');
  assert.throws(() => saveState(freshState(), raw), /其他页面/);
  delete globalThis.localStorage;
});

test('all offline shell assets exist and manifest uses relative app scope', async () => {
  const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  const shell = sw.split('const shell = [')[1].split('].map')[0];
  for (const [, path] of shell.matchAll(/'(\.\/[^']+)'/g)) {
    assert.ok((await readFile(new URL('../' + path, import.meta.url))).length);
  }
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const { src, sizes } of manifest.icons) {
    const png = await readFile(new URL('../' + src, import.meta.url));
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes);
  }
});

test('V1 JSON and local data keep original links, ordering, notes, templates and archive state', () => {
  const template = blankTemplate('历史模板');
  const old = { ...freshState(), version: 1, templates: [template] };
  old.categories = [{ id: 'test', name: '旧分类', archived: true, url: '', note: '旧备注',
    records: [{ ...record(large), note: '记录备注' }, record('0002')] }];
  old.settings.template = template.id;
  const original = JSON.stringify(old);
  const next = validate(old);
  assert.equal(next.version, 2);
  assert.deepEqual(next.categories[0].records, old.categories[0].records);
  assert.equal(next.categories[0].note, '旧备注');
  assert.equal(next.categories[0].templateId, template.id);
  assert.equal(next.categories[0].createdAt, null);
  assert.deepEqual(workCategories(next.categories), []);
  assert.deepEqual(validate(next), next);
  assert.equal(JSON.stringify(old), original);
  const merged = mergeBackup(freshState(), next).next;
  assert.deepEqual(merged.categories, next.categories);
  assert.deepEqual(merged.templates, next.templates);
  for (const publishedAt of ['2026-02-30T10:00', '12:34', '2026-01-01T28:00']) {
    assert.throws(() => validate({ ...next, categories: [{ ...next.categories[0], publishedAt }] }));
  }
});

test('pinned and fallback dates, status filtering, and independent template choice', () => {
  const a = newCategory('甲'), b = newCategory('乙'), c = newCategory('丙');
  a.publishedAt = '2001-01-01T12:34';
  b.publishedAt = '';
  c.publishedAt = '2002-03-04T15:16';
  c.ended = true;
  c.note = '找这里';
  const items = [a, b, c];
  assert.deepEqual(workCategories(items), [b, c, a]);
  a.pinned = true;
  assert.deepEqual(workCategories(items), [a, b, c]);
  assert.deepEqual(listCategories(items, '2002/03/04', '已结束'), [c]);
  assert.deepEqual(listCategories(items, '这里'), [c]);
  assert.deepEqual(listCategories(items, '甲'), [a]);
  const state = { ...freshState(), categories: items, templates: [blankTemplate('自定义')] };
  switchCategory(state, a.id);
  chooseTemplate(state, state.templates[0].id);
  switchCategory(state, b.id);
  assert.equal(state.settings.template, null);
  switchCategory(state, a.id);
  assert.equal(state.settings.template, state.templates[0].id);
  assert.deepEqual(validate(state), state);
});
