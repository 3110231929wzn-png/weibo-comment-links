const { chromium } = require(process.env.WEIBO_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('node:http');
const browserExe = process.env.WEIBO_CHROME || chromium.executablePath();
const rid1 = '909090909090909090901';
const rid2 = '909090909090909090902';
const rid3 = '909090909090909090903';
const source = rid => 'https://service.account.weibo.com/reportspamobile?rid=' + rid + '&type=2';
const direct = rid => 'https://weibo.cn/sinaurl?goto=sinaweibo%3A%2F%2Fdetailbulletincomment%3Fis_show_bulletin%3D3%26comment_id%3D' + rid;

async function fixture() {
  let updated = false;
  const types = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8',
    '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
  const server = createServer(async (req, res) => {
    const name = req.url.split('?')[0].replace(/^\/preview\//, '') || 'index.html';
    if (!/^[a-z0-9/_-]+\.(js|html|json|css|png)$/i.test(name)) return res.writeHead(404).end();
    try {
      let content = await fs.readFile(path.join(__dirname, '..', name));
      if (updated && name === 'sw.js') content = content.toString().replace("prefix + '1.1.0'", "prefix + 'test-update'");
      if (updated && name === 'index.html') content = content.toString().replace('版本 1.1.0', '更新测试版本');
      res.setHeader('Content-Type', types[path.extname(name)]);
      res.setHeader('Cache-Control', 'no-cache');
      res.end(content);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    base: 'http://127.0.0.1:' + server.address().port + '/preview/',
    update() { updated = true; },
    close() { server.close(); }
  };
}

async function main() {
  const app = await fixture();
  const base = process.env.WEIBO_BASE || app.base;
  const profile = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'weibo-browser-test-'));
  let browser;
  try {
    browser = await chromium.launchPersistentContext(profile, {
      executablePath: browserExe,
      viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true,
      permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true
    });
    const context = browser;
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const by = name => page.getByRole('button', { name, exact: true });
    const nav = async name => { await page.getByRole('navigation').getByText(name, { exact: true }).click(); };
    const formButton = name => page.getByRole('dialog').getByRole('button', { name, exact: true });
    const category = async (name) => {
      await by('＋ 新建分类').click();
      assert.match(await page.locator('#modal-publishedAt').inputValue(), /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
      await page.locator('#modal-name').fill(name);
      await formButton('保存分类').click();
    };
    const paste = async content => {
      await page.locator('#import-text').fill(content);
      await by('导入链接').click();
    };
    const template = async (name, title, style) => {
      await by('＋ 新建模板').click();
      await page.locator('#modal-name').fill(name);
      await page.locator('#modal-title').fill(title);
      await page.locator('#modal-row').fill('{序号}{RID} {链接}');
      await page.locator('#modal-numbering').selectOption(style);
      await formButton('保存模板').click();
    };
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await page.goto(base);
    assert.match(await page.locator('#current-count').textContent(), /0 条/);
    assert.ok(await noOverflow());
    await category('虚构分类甲');
    await paste(source(rid1));
    assert.match(await page.locator('#import-report').textContent(), /新增 1/);
    await paste('已转换：' + direct(rid1) + '。\n' + source(rid2) + '\n' + direct(rid2) + '\nhttps://example.org/bad');
    const report = await page.locator('#import-report').textContent();
    assert.match(report, /识别 3.*新增 1.*重复 2.*无效 1/s);
    assert.match(report, /第 4 行/);
    await paste(source(rid3));
    await by('撤销最近一次导入').click();
    await formButton('确认撤销').click();
    assert.match(await page.locator('#current-count').textContent(), /2 条/);
    console.log('PASS empty start; single and mixed batch; within/across batch dedup; invalid details; undo; long RID');

    await category('虚构分类乙');
    await paste(direct(rid1));
    await formButton('跳过冲突项').click();
    assert.match(await page.locator('#current-count').textContent(), /0 条/);
    await paste(direct(rid1));
    await formButton('也保存到当前分类').click();
    assert.match(await page.locator('#current-count').textContent(), /1 条/);
    await page.locator('#current-category').selectOption({ label: '虚构分类甲' });
    assert.match(await page.locator('#current-count').textContent(), /2 条/);
    await nav('分类');
    const item2 = page.locator('#records article').filter({ hasText: 'RID ' + rid2 });
    await item2.getByRole('button', { name: '上移' }).click();
    assert.match(await page.locator('#records article').first().textContent(), new RegExp(rid2));
    await item2.getByText('查看原始链接', { exact: true }).click();
    await item2.getByRole('link', { name: source(rid2) }).waitFor({ state: 'visible' });
    assert.ok(await noOverflow());
    await item2.getByRole('button', { name: '加备注' }).click();
    await page.locator('#modal-note').fill('<虚构备注>');
    await formButton('保存备注').click();
    await page.locator('#record-search').fill('<虚构备注>');
    assert.equal(await page.locator('#records article').count(), 1);
    await page.locator('#record-search').clear();
    const categoryB = page.locator('#category-list article').filter({ hasText: '虚构分类乙' });
    const more = async (card, name) => {
      if (await card.locator('details').getAttribute('open') === null) await card.locator('summary').click();
      await card.getByRole('button', { name, exact: true }).click();
    };
    const first = page.locator('#category-list article').first();
    await more(categoryB, '编辑');
    await page.locator('#modal-publishedAt').fill('2005-04-03T12:36');
    await page.locator('#modal-note').fill('测试备注');
    await page.locator('#modal-url').fill('https://weibo.com/example');
    await formButton('保存分类').click();
    assert.match(await first.textContent(), /分类甲/);
    assert.equal(await categoryB.getByText('打开原博').getAttribute('href'), 'https://weibo.com/example');
    await more(categoryB, '复制原博链接');
    await page.getByRole('status').getByText(/已复制/).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://weibo.com/example');
    await more(categoryB, '置顶');
    assert.match(await first.textContent(), /分类乙/);
    await more(categoryB, '取消置顶');
    assert.match(await first.textContent(), /分类甲/);
    for (const query of ['分类乙', '2005-04-03', '测试备注']) {
      await page.locator('#category-search').fill(query);
      assert.equal(await page.locator('#category-list article').count(), 1);
      assert.match(await first.textContent(), /分类乙/);
    }
    await page.locator('#category-search').clear();
    await more(categoryB, '编辑');
    await page.locator('#modal-publishedAt').clear();
    await formButton('保存分类').click();
    assert.match(await categoryB.textContent(), /创建 \d{4}/);
    await more(categoryB, '标记结束');
    await page.locator('#category-status').selectOption({ label: '已结束' });
    assert.equal(await page.locator('#category-list article').count(), 1);
    await more(categoryB, '归档');
    assert.equal(await categoryB.count(), 0);
    assert.equal(await page.locator('#current-category option').count(), 2);
    await page.locator('#category-status').selectOption({ label: '已归档' });
    await more(categoryB, '恢复');
    await page.locator('#category-status').selectOption('');
    assert.match(await categoryB.locator('.pill').textContent(), /已结束/);
    await more(categoryB, '置顶');
    await more(categoryB, '删除');
    await formButton('取消').click();
    assert.ok(await noOverflow());
    console.log('PASS dates, edit, URL copy, pin, search, statuses, archive and restore');
    assert.equal(await categoryB.count(), 1);
    await page.locator('#records input[data-rid="' + rid2 + '"]').check();
    await nav('模板');
    await template('排版 A', '测试 {所属微博} 共 {数量} 条', 'circle');
    await template('排版 B', '第二套模板', 'comma');
    await nav('工作台');
    assert.match(await page.locator('#preview').textContent(), new RegExp('第二套模板\\n1、' + rid2));
    await page.locator('#active-template').selectOption({ label: '排版 A' });
    const complete = await page.locator('#preview').textContent();
    assert.match(complete, new RegExp('共 2 条\\n① ' + rid2 + '.*\\n② ' + rid1));
    await page.locator('#selected-only').check();
    assert.match(await page.locator('#preview').textContent(), new RegExp('共 1 条\\n① ' + rid2));
    await by('复制文案').click();
    const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
    assert.equal(copied, await page.locator('#preview').textContent());
    const [txt] = await Promise.all([page.waitForEvent('download'), by('导出 TXT').click()]);
    assert.equal(await fs.readFile(await txt.path(), 'utf8'), copied);
    await page.locator('#selected-only').uncheck();
    await nav('分类');
    await by('删除选中').click();
    await formButton('确认删除').click();
    await nav('工作台');
    assert.match(await page.locator('#preview').textContent(), new RegExp('共 1 条\\n① ' + rid1));
    console.log('PASS cross-category skip/retain; switching; archive/restore; sort; note/search; mobile wrapping; template switch and selected output; clipboard; UTF-8 TXT; renumbering');

    await nav('设置');
    await page.locator('#theme').selectOption('dark');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    const [backup] = await Promise.all([page.waitForEvent('download'), by('导出 JSON 备份').click()]);
    const backupBuffer = await fs.readFile(await backup.path());
    const data = JSON.parse(backupBuffer);
    assert.equal(data.version, 2);
    assert.equal(data.categories.length, 2);
    const savedB = data.categories.find(item => item.name === '虚构分类乙');
    assert.ok(savedB.ended && savedB.pinned && savedB.createdAt && savedB.updatedAt);
    assert.equal(savedB.publishedAt, '');
    assert.equal(data.templates.length, 2);
    assert.ok(data.settings.lastBackup);
    await page.reload();
    assert.doesNotMatch(await page.locator('#backup-date').textContent(), /尚未/);
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    const offerBackup = buffer => page.locator('#backup-file').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer });
    await offerBackup(Buffer.from('{"version":999}'));
    await page.getByRole('status').getByText(/不支持/).waitFor();
    await offerBackup(backupBuffer);
    await formButton('合并导入').click();
    assert.match(await page.getByRole('status').textContent(), /重复 2/);
    await by('清除本地数据').click();
    await formButton('清除全部数据').click();
    await offerBackup(backupBuffer);
    await formButton('覆盖恢复').click();
    await formButton('取消').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'system');
    await offerBackup(backupBuffer);
    await formButton('覆盖恢复').click();
    await formButton('确认覆盖').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await nav('工作台');
    assert.match(await page.locator('#preview').textContent(), new RegExp(rid1));
    console.log('PASS dark theme; JSON download, rejection, merge, confirmation and replace; persistence');

    const key = 'weibo-comment-links:data';
    const legacy = { ...data, version: 1, categories: data.categories.map(item => {
      const { id, name, url, note, archived, records } = item;
      return { id, name, url, note, archived, records };
    }) };
    const legacyJson = JSON.stringify(legacy);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [key, legacyJson]);
    await page.reload();
    assert.match(await page.locator('#preview').textContent(), new RegExp(rid1));
    assert.equal(await page.evaluate(key => localStorage.getItem(key + ':before-v2'), key), legacyJson);
    await nav('分类');
    const categoryA = page.locator('#category-list article').filter({ hasText: '虚构分类甲' });
    await more(categoryA, '归档');
    await more(categoryA, '恢复');
    await categoryA.getByRole('button', { name: '切换分类' }).click();
    await nav('工作台');
    assert.match(await page.locator('#preview').textContent(), /测试 虚构分类甲/);
    await nav('设置');
    const [snapshot] = await Promise.all([page.waitForEvent('download'), by('下载升级前的 V1.0 备份').click()]);
    assert.equal(await fs.readFile(await snapshot.path(), 'utf8'), legacyJson);
    await offerBackup(Buffer.from(legacyJson));
    await formButton('覆盖恢复').click();
    await formButton('确认覆盖').click();
    await nav('工作台');
    assert.match(await page.locator('#preview').textContent(), new RegExp(rid1));
    console.log('PASS legacy browser storage, original snapshot, template retention and legacy JSON restore');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const cdp = await context.newCDPSession(page);
    const install = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(install.installabilityErrors, []);
    assert.equal(await page.evaluate(() => window.innerWidth), 375);
    await context.setOffline(true);
    await page.reload();
    assert.match(await page.locator('#preview').textContent(), new RegExp(rid1));
    await paste(source(rid3));
    assert.match(await page.locator('#current-count').textContent(), /2 条/);
    await page.reload();
    assert.match(await page.locator('#preview').textContent(), new RegExp(rid3));
    assert.ok(await noOverflow());
    assert.deepEqual(errors, []);
    console.log('PASS Chromium PWA installability; real offline reload and write; no page errors');

    if (base === app.base) {
      await context.setOffline(false);
      const secondTab = await context.newPage();
      await secondTab.goto(base);
      await secondTab.waitForFunction(() => !!navigator.serviceWorker.controller);
      app.update();
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
      const update = by('更新应用');
      await update.waitFor({ state: 'visible' });
      await page.locator('#import-text').fill('暂未导入的草稿');
      await update.click();
      await page.getByRole('status').getByText(/请先保存/).waitFor();
      await page.locator('#import-text').clear();
      await Promise.all([page.waitForEvent('load'), update.click()]);
      assert.match(await page.locator('#settings').textContent(), /更新测试版本/);
      assert.match(await page.locator('#preview').textContent(), new RegExp(rid3));
      await secondTab.getByRole('button', { name: '更新应用' }).waitFor({ state: 'visible' });
      assert.deepEqual(await page.evaluate(async () => (await caches.keys()).map(key => key.split(':').at(-1))), ['test-update']);
      console.log('PASS PWA update prompt, draft protection, cache replacement and preservation of local data');
    }
  } finally {
    await browser?.close();
    app.close();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
