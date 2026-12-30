const assert=require('node:assert/strict');
const fs=require('node:fs/promises');

module.exports=async (chromium,executablePath,base,source,direct)=>{
  const browser=await chromium.launch({executablePath});
  try {
    const p=await browser.newPage({viewport:{width:320,height:740},isMobile:true,hasTouch:true,
      permissions:['clipboard-read','clipboard-write'],acceptDownloads:true});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',err=>errors.push(err.message));
    const btn=name=>p.getByRole('button',{name,exact:true}).click();
    const modal=name=>p.locator('#modal').getByRole('button',{name,exact:true}).click();
    const clipboard=()=>p.evaluate(()=>navigator.clipboard.readText()).then(s=>s.replace(/\r\n/g,'\n'));
    const data=key=>p.evaluate(k=>JSON.parse(localStorage.getItem('weibo-comment-links:'+k)),key);
    const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth));
    const download=async name=>{
      const [file]=await Promise.all([p.waitForEvent('download'),btn(name)]);
      return file.path();
    };
    const post='https://weibo.com/123456789/AAAA';
    const second='https://weibo.com/123456789/BBBB';
    const a='https://example.org/item?q=1', b='https://example.org/item?q=2';
    const create=async (name,links)=>{
      await p.goto(base+'#tasks/new');
      await p.fill('[name=title]',name);
      if(links) {
        await p.fill('#task-editor [name=post]',post);
        await p.fill('#batch',[a,a,b,a].join('\n'));
      }
      await btn('发布任务');
      await p.waitForSelector('#generate-notice');
    };
    await create('活动',true);
    const old=await data('tasks');
    await btn('生成通知');
    await fits();
    const expected='活动\n原博：'+post+'\n\n'+a+'\n\n'+b;
    assert.equal(await p.inputValue('#link-groups textarea'),expected);
    assert.equal(old.tasks[0].links.length,2);
    await modal('新建模板');
    await p.fill('#modal-name','普通');
    await modal('保存模板');
    assert.equal(await p.locator('#notice-clone,#template-notice').count(),0);
    await modal('新建模板');
    await p.fill('#modal-name','宣传');
    await p.fill('#modal-body','请关注 {任务名称}\n原博：{原帖链接}\n\n{相关链接}');
    await modal('保存模板');
    await modal('编辑模板');
    await p.fill('#modal-body','宣传 {任务名称}\n原博：{原帖链接}\n\n{相关链接}');
    await modal('保存模板');
    await modal('设为默认');
    await p.reload();
    await btn('生成通知');
    await fits();
    assert.equal(await p.inputValue('#link-groups textarea'),expected.replace('活动','宣传 活动'));
    assert.equal(await p.locator('#notice-choice option').count(),2);
    await p.selectOption('#notice-choice',{label:'普通'});
    assert.equal(await p.inputValue('#link-groups textarea'),expected);
    await p.fill('#link-groups textarea','手动调整\n'+expected);
    await modal('复制');
    await p.locator('#link-groups').getByText('已复制').waitFor();
    await modal('取消');
    assert.equal(await clipboard(),'手动调整\n'+expected);
    assert.deepEqual((await data('tasks')).tasks,old.tasks);
    await create('无链接',false);
    await btn('生成通知');
    assert.equal(await p.inputValue('#link-groups textarea'),'宣传 无链接');
    await modal('编辑模板');
    await p.fill('#modal-body','宣传 {任务名称}\n原帖：\n{原帖链接}\n相关链接：\n{相关链接}');
    await modal('保存模板');
    assert.equal(await p.inputValue('#link-groups textarea'),'宣传 无链接');
    await modal('取消');
    await p.click('[data-screen=settings]');
    const full=await data('tasks');
    const file=await download('导出任务 JSON');
    assert.deepEqual(JSON.parse(await fs.readFile(file)),full);
    await p.click('[data-screen=tasks]');
    await p.locator('.task-row h2 a').first().click();
    await btn('生成通知');
    p.once('dialog',d=>d.accept());
    await modal('删除模板');
    assert.equal(await p.locator('#notice-choice option').count(),1);
    await modal('取消');
    await p.click('[data-screen=settings]');
    const restore=async (input,count)=>{
      p.once('dialog',d=>d.accept());
      await p.setInputFiles('#task-file',input);
      await p.waitForFunction(n=>JSON.parse(localStorage.getItem('weibo-comment-links:tasks')).tasks.length===n,count);
    };
    await restore({name:'old.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(old))},1);
    assert.equal((await data('tasks')).notices.items.length,1);
    await restore(file,2);
    assert.deepEqual(await data('tasks'),full);
    console.log('PASS notification CRUD, default, refresh, exact URL dedup, editing, clipboard, isolation and backups');

    await p.click('#assistant-home');
    const category=async (name,url,ids)=>{
      await p.selectOption('#current-category','');
      await p.fill('#post-name',name);
      await p.fill('#post-url',url);
      await p.fill('#import-text',ids.map(source).join('\n'));
      await btn('导入链接');
    };
    await category('昵称甲',post,['00001','00002']);
    await category('昵称乙',second,['00003']);
    await category('没有网址','',['00004','00005']);
    await category('重复原帖',post,['00006']);
    await category('误填举报页',source('00007'),['00007']);
    const original=await data('data');
    await p.reload();
    const expectedOrder=['误填举报页','重复原帖','没有网址','昵称乙','昵称甲'];
    await btn('分组导出');
    await modal('全选');
    await modal('导出选中内容');
    await fits();
    const exported=p.locator('#export-groups section');
    assert.deepEqual(await exported.locator('h2').allTextContents(),expectedOrder);
    const first=['昵称甲\n原博：'+post,'1️⃣ '+direct('00001'),'2️⃣ '+direct('00002')].join('\n\n');
    assert.equal(await exported.last().locator('textarea').inputValue(),first);
    assert.equal(await exported.nth(1).locator('textarea').inputValue(),'重复原帖\n原博：'+post+'\n\n1️⃣ '+direct('00006'));
    assert.equal(await exported.nth(2).locator('textarea').inputValue(),'没有网址\n1️⃣ '+direct('00004')+'\n\n2️⃣ '+direct('00005'));
    await exported.last().getByRole('button',{name:'复制本组'}).click();
    assert.equal(await clipboard(),first);
    const [txt]=await Promise.all([
      p.waitForEvent('download'),
      exported.last().getByRole('button',{name:'导出 TXT'}).click()
    ]);
    assert.equal(await fs.readFile(await txt.path(),'utf8'),first);
    await modal('取消');
    assert.deepEqual(await data('data'),original);
    await btn('复制链接');
    assert.equal(await clipboard(),direct('00007'));
    await p.click('[data-screen=settings]');
    const saved=JSON.parse(await fs.readFile(await download('导出 JSON 备份')));
    assert.deepEqual(saved.categories,original.categories);
    await p.click('#assistant-home');
    await btn('分组导出');
    await modal('全选');
    await modal('清空选择');
    assert.equal(await p.locator('#groups-list input:checked').count(),0);
    await p.locator('#groups-list input').last().check();
    await modal('导出选中内容');
    assert.equal(await exported.count(),1);
    assert.equal(await exported.locator('textarea').inputValue(),first);
    await modal('取消');
    await p.selectOption('#current-category',original.categories[0].id);
    await p.fill('#post-name','昵称甲更新');
    await btn('保存贴文');
    await btn('分组导出');
    await modal('全选');
    await modal('导出选中内容');
    assert.equal(await exported.first().locator('h2').textContent(),'昵称甲更新');
    await modal('取消');
    await p.fill('#post-name','昵称甲');
    await btn('保存贴文');
    await p.selectOption('#current-category',original.categories[0].id);
    const before=await data('data');
    await btn('生成文案');
    const auto=await p.inputValue('#link-groups textarea');
    assert.equal(auto,first);
    await p.fill('#link-groups textarea','临时修改\n'+auto);
    await modal('复制');
    await p.locator('#link-groups').getByText('已复制').waitFor();
    assert.equal(await clipboard(),'临时修改\n'+auto);
    await btn('清空');
    assert.equal(await p.inputValue('#link-groups textarea'),'');
    assert.deepEqual(await data('data'),before);
    await btn('重新生成');
    assert.equal(await p.inputValue('#link-groups textarea'),auto);
    await modal('取消');
    assert.ok(await p.locator('.comment-card').isHidden());
    assert.deepEqual(await data('data'),before);
    const ids=Array.from({length:12},(_,i)=>String(70001+i));
    await category('分组测试',post,ids);
    const snapshot=await data('data');
    await btn('生成文案');
    await fits();
    const emoji='1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟'.split(' ');
    assert.ok(await p.isChecked('#group-space'));
    assert.equal(await p.inputValue('#group-size'),'10');
    assert.deepEqual(await p.locator('#link-groups .heading small').allTextContents(),['10 条链接','2 条链接']);
    for(const size of [5,10]) for(const space of [true,false]){
      await p.selectOption('#group-size',String(size));
      await p.locator('#group-space').setChecked(space);
      const groups=p.locator('#link-groups section');
      assert.equal(await groups.count(),Math.ceil(ids.length/size));
      for(let i=0;i<ids.length;i+=size){
        const group=groups.nth(i/size);
        const title='第'+'一二三'[i/size]+'组';
        const expected='分组测试\n'+title+'\n原博：'+post+'\n\n'+ids.slice(i,i+size).map((id,j)=>emoji[j]+' '+direct(id)).join(space?'\n\n':'\n');
        assert.equal(await group.locator('textarea').inputValue(),expected);
        await group.getByText('复制'+title,{exact:true}).click();
        await group.getByText(title+'已复制').waitFor();
        assert.equal(await clipboard(),expected);
      }
    }
    assert.deepEqual(await data('data'),snapshot);
    console.log('PASS toolbox 12 links, 5/10 groups, spacing, clipboard isolation, unchanged data');
    console.log('PASS sorted independent export groups, clipboard, TXT content, preview and intact backups');
  } finally {await browser.close();}
};
