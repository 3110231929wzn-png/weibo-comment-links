const assert = require('node:assert/strict');

module.exports=async (chromium,executablePath,base)=>{
  const browser=await chromium.launch({executablePath});
  try {
    const shared='https://example.org/a';
    const other=shared+'?x=1';
    const tasks=['数据甲','宣传乙','数据丙','已归档','草稿'].map((title,i)=>({
      id:'00000000-0000-4000-8000-00000000000'+i,title,category:i===1?'宣传':'数据',
      publishedAt:i===4?null:'2026-12-1'+i+'T08:00:00Z',createdAt:'2026-12-10T01:00:00Z',
      updatedAt:'2026-12-10T02:00:00Z',start:'',end:'',archived:i===3,pinned:false,resident:false,
      post:i===0?'https://weibo.com/123/XYZ':'',status:'进行中',notice:'私人原文',note:'',
      links:(i===2?[]:[shared,shared,other]).map(url=>({url,label:''}))
    }));
    const key='weibo-comment-links:tasks';
    const state={version:1,tasks,notices:{items:[{id:'old',name:'单条',body:'通知：{任务名称}'}],defaultId:'old'}};
    async function page(mobile) {
      const p=await browser.newPage({viewport:{width:mobile?320:1200,height:740},hasTouch:mobile,
        isMobile:mobile,permissions:['clipboard-read','clipboard-write']});
      p.setDefaultTimeout(4000);
      await p.goto(base);
      await p.evaluate(([k,s])=>localStorage.setItem(k,JSON.stringify(s)),[key,state]);
      await p.reload();
      await p.waitForSelector('.task-row');
      return p;
    }
    const p=await page(false);
    const btn=name=>p.getByRole('button',{name,exact:true}).click();
    const card=i=>p.locator('.task-row').filter({hasText:tasks[i].title});
    const count=async n=>assert.equal(await p.innerText('#picked-count'),'已选择 '+n+' 项');
    await card(0).locator('.pick-task').click();
    await count(1);
    await btn('生成合并通知');
    assert.equal(await p.inputValue('#notice-text'),'1️⃣ 通知：数据甲');
    await btn('取消');
    await card(1).locator('h2').click();
    await count(2);
    await card(1).locator('h2').click();
    await count(1);
    await btn('宣传');
    await btn('全选');
    await count(2);
    await btn('全部');
    await btn('全选');
    await count(3);
    await btn('生成合并通知');
    assert.ok(await p.isVisible('#missing-list'));
    await btn('追加任务列表并生成');
    assert.ok((await p.inputValue('#notice-text')).includes('【数据丙】'));
    await btn('新建模板');
    await p.fill('#modal-name','合并');
    await p.fill('#modal-body','今日通知\n\n{任务列表}\n\n谢谢');
    await btn('保存模板');
    const urls='相关链接：\n1. '+shared+'\n2. '+other;
    const expected='今日通知\n\n1️⃣ 【数据丙】\n2️⃣ 【宣传乙】\n'+urls+
      '\n3️⃣ 【数据甲】\n原帖：'+tasks[0].post+'\n'+urls+'\n\n谢谢';
    assert.equal(await p.inputValue('#notice-text'),expected);
    await p.fill('#notice-text',expected+'！');
    await btn('复制通知');
    const copied=await p.evaluate(()=>navigator.clipboard.readText());
    assert.equal(copied.replace(/\r\n/g,'\n'),expected+'！');
    assert.deepEqual(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).tasks,key),tasks);
    await btn('取消选择');
    await p.reload();
    await card(0).locator('.pick-task').click();
    await card(1).locator('h2').click();
    await btn('生成合并通知');
    await p.selectOption('#notice-choice',{label:'合并'});
    assert.ok((await p.inputValue('#notice-text')).startsWith('今日通知'));
    await btn('取消');
    await btn('取消选择');
    assert.ok(await p.isHidden('#batch-actions'));
    await card(0).locator('.pick-task').click();
    await p.click('#assistant-home');
    await p.waitForSelector('#work');
    await p.click('[data-screen=tasks]');
    await p.waitForSelector('.task-row');
    assert.ok(await p.isHidden('#batch-actions'));
    await p.click('a[href="#tasks/archive"]');
    await p.waitForSelector('.passive-status');
    assert.equal(await p.locator('.pick-task').count(),0);

    const m=await page(true);
    const cdp=await m.context().newCDPSession(m);
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    const first=m.locator('.task-row h2').first();
    const pos=await first.boundingBox();
    const x=pos.x+20,y=pos.y+10;
    await touch('touchStart',x,y);
    for(let i=1;i<=6;i++) await touch('touchMove',x,y-20*i);
    await touch('touchEnd');
    await m.waitForTimeout(600);
    assert.ok(await m.evaluate(()=>scrollY>0));
    assert.ok(await m.isHidden('#batch-actions'));
    await first.scrollIntoViewIfNeeded();
    const target=await first.boundingBox();
    await touch('touchStart',x,target.y+10);
    await m.waitForTimeout(580);
    await touch('touchEnd');
    await m.waitForSelector('#batch-actions');
    assert.equal(await m.innerText('#picked-count'),'已选择 1 项');
    assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await m.locator('.task-row h2').nth(1).tap();
    assert.equal(await m.innerText('#picked-count'),'已选择 2 项');
    if (process.env.CHECK_DIR) await m.screenshot({path:require('path').join(process.env.CHECK_DIR,'multi206.png')});
    await m.tap('#combine-tasks');
    await m.selectOption('#notice-choice',{label:'基础合并格式'});
    assert.ok((await m.inputValue('#notice-text')).includes('【数据丙】'));
    assert.ok(await m.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth));
    await m.locator('#cancel-dialog').tap();
    await m.tap('#cancel-pick');
    await first.tap();
    await m.waitForSelector('#generate-notice');
    const sample=Array.from({length:11},(_,i)=>({...tasks[2],id:tasks[0].id.slice(0,-2)+String(i).padStart(2,'0'),
      title:'任务'+(i+1),publishedAt:new Date(1700000000000-i*60000).toISOString()}));
    const raw=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)).tasks,key);
    const seed=async data=>{
      await p.goto(base+'#tasks');
      await p.evaluate(([k,tasks])=>localStorage.setItem(k,JSON.stringify({version:1,tasks})),[key,data]);
      await p.reload();
      await p.waitForSelector('[data-pick]');
    };
    const emoji='1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟 1️⃣1️⃣'.split(' ');
    for(const n of [1,5,6,10,11]){
      const data=sample.slice(0,n).reverse();
      await seed(data);
      await p.locator('[data-pick]').last().click();
      await btn('全选');
      await btn('生成合并通知');
      assert.equal(await p.inputValue('#group-size'),'5');
      assert.ok(await p.isChecked('#group-space'));
      for(const size of [5,10]) for(const blank of [true,false]){
        await p.selectOption('#group-size',String(size));
        await p.locator('#group-space').setChecked(blank);
        const lines=emoji.slice(0,n).map((e,i)=>e+' '+(n===1?'任务1':'【任务'+(i+1)+'】'));
        if(blank && n>size) lines[size]='\n'+lines[size];
        if(blank && size===5 && n===11) lines[10]='\n'+lines[10];
        assert.equal(await p.inputValue('#notice-text'),lines.join('\n'));
      }
      await btn('取消');
      assert.deepEqual(await raw(),data);
    }
    await seed(tasks);
    await card(0).locator('.pick-task').click();
    await card(1).locator('h2').click();
    p.once('dialog',d=>d.dismiss());
    await btn('一起结束');
    assert.deepEqual(await raw(),tasks);
    p.once('dialog',d=>d.accept());
    await btn('一起结束');
    assert.equal(await p.locator('[data-group=已结束] article').count(),2);
    const after=await raw();
    assert.deepEqual(after.slice(2),tasks.slice(2));
    for(const i of [0,1]) assert.deepEqual(after[i],{...tasks[i],status:'已结束',updatedAt:after[i].updatedAt});
    const legacy={...tasks[0],start:'2026-12-01T12:01',end:'2026-12-02T12:10',note:'旧备注'};
    for(const k of ['category','resident','pinned']) delete legacy[k];
    await seed([legacy]);
    assert.deepEqual(await raw(),[legacy]);
    await card(0).locator('h2 a').click();
    await p.click('a[href^="#tasks/edit/"]');
    await p.click('[data-work=宣传]');
    await btn('保存修改');
    await p.waitForSelector('#generate-notice');
    const [edited]=await raw();
    assert.deepEqual(edited.categories,['数据','宣传']);
    for(const k of Object.keys(legacy)) if(k!=='updatedAt') assert.deepEqual(edited[k],legacy[k]);
    await p.click('#tasks a[href="#tasks"]');
    for(const c of ['数据','宣传','反黑']){
      await btn(c);
      assert.equal(await p.locator('.task-row').count(),c==='反黑'?0:1);
    }
    console.log('PASS 20 notice combinations, cancel/confirm, archive exclusion, legacy edit and multiple filters');
    console.log('PASS desktop and touch multi-select, scroll, scoped select all, order, fallback, dedup per task, clipboard and unchanged tasks');
  } finally {await browser.close();}
};
