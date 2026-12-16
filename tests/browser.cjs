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
      if (updated && name === 'sw.js') content = content.toString().replace("prefix + '2.0.9'", "prefix + 'test-update'");
      if (updated && name === 'index.html') content = content.toString().replace('版本 2.0.9', '更新测试版本');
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
    const nav = async name => { await page.locator('nav').getByText(name==='工作台'?'工具箱':name, { exact: true }).click(); };
    const formButton = name => page.getByRole('dialog').getByRole('button', { name, exact: true });
    const category = async (name) => {
      await by('新建贴文').click();
      assert.match(await page.locator('#modal-publishedAt').inputValue(), /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
      await page.locator('#modal-name').fill(name);
      await formButton('保存贴文').click();
    };
    const paste = async content => {
      await page.locator('#import-text').fill(content);
      await by('导入链接').click();
    };
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await page.goto(base + '#work');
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
    const expected = '1. '+direct(rid1)+'\n2. '+direct(rid2);
    assert.equal(await page.inputValue('#preview'), expected);
    await page.reload();
    assert.equal(await page.inputValue('#preview'), expected);
    await category('虚构分类乙');
    await paste(direct(rid1));
    assert.match(await page.locator('#current-count').textContent(), /1 条/);
    await page.locator('#current-category').selectOption({ label: '虚构分类甲' });
    assert.match(await page.locator('#current-count').textContent(), /2 条/);
    const item2 = page.locator('#records article').filter({ hasText: 'RID ' + rid2 });
    await item2.getByText('查看原始链接', { exact: true }).click();
    await item2.getByRole('link', { name: source(rid2) }).waitFor({ state: 'visible' });
    assert.ok(await noOverflow());
    await item2.getByRole('button', { name: '加备注' }).click();
    await page.locator('#modal-note').fill('<虚构备注>');
    await formButton('保存备注').click();
    await page.locator('#record-search').fill('<虚构备注>');
    assert.equal(await page.locator('#records article').count(), 1);
    await page.locator('#record-search').clear();
    const picker = page.locator('#current-category');
    const categoryB = page.locator('#post-actions');
    const more = async (card, name) => {
      const button = card.getByRole('button', { name, exact: true });
      if (!await button.isVisible()) await card.locator('summary').click();
      await button.click();
    };
    const first = picker.locator('option').nth(1);
    const idB = await picker.locator('option').filter({hasText:'虚构分类乙'}).getAttribute('value');
    await page.fill('#import-text','暂存甲');
    await picker.selectOption(idB);
    assert.equal(await page.inputValue('#import-text'),'');
    await more(categoryB,'编辑');
    await page.locator('#modal-publishedAt').fill('2005-04-03T12:36');
    await page.locator('#modal-note').fill('测试备注');
    await page.locator('#modal-url').fill('https://weibo.com/example');
    await formButton('保存贴文').click();
    assert.match(await first.textContent(), /分类甲/);
    assert.equal(await categoryB.getByText('打开原微博').getAttribute('href'), 'https://weibo.com/example');
    await more(categoryB, '复制原微博链接');
    await page.getByRole('status').getByText(/已复制/).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://weibo.com/example');
    await more(categoryB, '置顶');
    assert.match(await first.textContent(), /分类乙/);
    await more(categoryB, '取消置顶');
    assert.match(await first.textContent(), /分类甲/);
    await more(categoryB, '编辑');
    await page.locator('#modal-publishedAt').clear();
    await formButton('保存贴文').click();
    assert.match(await categoryB.textContent(), /创建 \d{4}/);
    await more(categoryB, '标记结束');
    assert.match(await picker.locator('option:checked').textContent(), /已结束/);
    await more(categoryB,'归档');
    assert.equal(await page.isVisible('#import-form'),false);
    assert.match(await picker.locator('option:checked').textContent(), /已归档/);
    await more(categoryB,'恢复');
    assert.equal(await page.isVisible('#import-form'),true);
    assert.match(await categoryB.locator('.pill').textContent(), /已结束/);
    await more(categoryB, '置顶');
    await more(categoryB, '删除');
    await formButton('取消').click();
    assert.ok(await noOverflow());
    console.log('PASS dates, edit, URL copy, pin, search, statuses, archive and restore');
    await picker.selectOption({label:'虚构分类甲'});
    assert.equal(await page.inputValue('#import-text'),'暂存甲');
    await page.locator('#records input[data-rid="' + rid2 + '"]').check();
    await by('复制选中').click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),direct(rid2));
    await nav('工作台');
    assert.equal(await page.locator('#selected-only').count(),0);
    assert.equal(await page.inputValue('#preview'), expected);
    await by('复制文案').click();
    assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),expected);
    const [full] = await Promise.all([page.waitForEvent('download'), by('导出 TXT').click()]);
    assert.equal(await fs.readFile(await full.path(),'utf8'),expected);
    await by('删除选中').click();
    await formButton('确认删除').click();
    await nav('工作台');
    assert.equal(await page.inputValue('#preview'),'1. '+direct(rid1));
    console.log('PASS independent posts, stable order, selection, clipboard, TXT, renumbering');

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
    assert.equal(data.templates.length, 0);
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
    assert.match(await page.locator('#preview').inputValue(), new RegExp(rid1));
    console.log('PASS dark theme; JSON download, rejection, merge, confirmation and replace; persistence');

    if (base === app.base) await require('./tasks.cjs')(page, base);
    const key = 'weibo-comment-links:data';
    const legacy = { ...data, version: 1, categories: data.categories.map(item => {
      const { id, name, url, note, archived, records } = item;
      return { id, name, url, note, archived, records };
    }) };
    const legacyJson = JSON.stringify(legacy);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [key, legacyJson]);
    await page.reload();
    assert.match(await page.locator('#preview').inputValue(), new RegExp(rid1));
    assert.equal(await page.evaluate(key => localStorage.getItem(key + ':before-v2'), key), legacyJson);
    await page.goto(base+'#categories');
    await page.waitForSelector('#work');
    assert.equal(await page.locator('#assistant-tabs,#categories').count(),0);
    await more(categoryB, '归档');
    await more(categoryB, '恢复');
    await nav('工作台');
    assert.equal(await page.inputValue('#preview'),'1. '+direct(rid1));
    await nav('设置');
    const [snapshot] = await Promise.all([page.waitForEvent('download'), by('下载升级前的 V1.0 备份').click()]);
    assert.equal(await fs.readFile(await snapshot.path(), 'utf8'), legacyJson);
    await offerBackup(Buffer.from(legacyJson));
    await formButton('覆盖恢复').click();
    await formButton('确认覆盖').click();
    await nav('工作台');
    assert.match(await page.locator('#preview').inputValue(), new RegExp(rid1));
    await picker.selectOption(idB);
    await more(categoryB,'删除');
    await formButton('确认删除').click();
    assert.equal(await picker.locator('option').count(),2);
    await nav('工作台');
    assert.equal(await page.inputValue('#preview'),'1. '+direct(rid1));
    console.log('PASS legacy snapshot, restore and isolated post deletion');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const cdp = await context.newCDPSession(page);
    const install = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(install.installabilityErrors, []);
    assert.equal(await page.evaluate(() => window.innerWidth), 375);
    await context.setOffline(true);
    await page.reload();
    assert.match(await page.locator('#preview').inputValue(), new RegExp(rid1));
    await paste(source(rid3));
    assert.match(await page.locator('#current-count').textContent(), /2 条/);
    await page.reload();
    assert.match(await page.locator('#preview').inputValue(), new RegExp(rid3));
    assert.ok(await noOverflow());
    assert.deepEqual(errors, []);
    console.log('PASS Chromium PWA installability; real offline reload and write; no page errors');

    if (base === app.base) {
      await context.setOffline(false);
      await require('./batch.cjs')(chromium,browserExe,base);
      await require('./notifications.cjs')(chromium,browserExe,base,source,direct);
      await require('./autosave.cjs')(chromium,browserExe,base);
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
      assert.match(await page.locator('#preview').inputValue(), new RegExp(rid3));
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
