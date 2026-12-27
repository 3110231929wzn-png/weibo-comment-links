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
    assert.ok(await p.isDisabled('#combine-tasks'));
    await card(1).locator('h2').click();
    await count(2);
    await card(1).locator('h2').click();
    await count(1);
    await btn('宣传');
    await btn('全选');
    await count(2);
    assert.ok(await p.isEnabled('#combine-tasks'));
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
    const urls='1️⃣ '+shared+'\n\n2️⃣ '+other;
    const expected='今日通知\n\n【数据丙】\n\n【宣传乙】\n'+urls+
      '\n\n【数据甲】\n原博：'+tasks[0].post+'\n\n'+urls+'\n\n谢谢';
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
    const raw=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)).tasks,key);
    const seed=async data=>{
      await p.goto(base+'#tasks');
      await p.evaluate(([k,tasks])=>localStorage.setItem(k,JSON.stringify({version:1,tasks})),[key,data]);
      await p.reload();
      await p.waitForSelector('[data-pick]');
    };
    const emoji='1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟 1️⃣1️⃣'.split(' ');
    for(const n of [1,5,6,10,11,12]){
      const links=Array.from({length:n},(_,i)=>({label:'说明',url:'https://example.org/'+(i+1)}));
      const data=[{...tasks[0],links}];
      await seed(data);
      await card(0).locator('h2 a').click();
      await btn('生成通知');
      assert.equal(await p.inputValue('#group-size'),'5');
      assert.ok(await p.isChecked('#group-space'));
      for(const size of [5,10]) for(const blank of [true,false]){
        await p.selectOption('#group-size',String(size));
        await p.locator('#group-space').setChecked(blank);
        const blocks=p.locator('#link-groups section');
        assert.equal(await blocks.count(),Math.ceil(n/size));
        assert.equal(await p.locator('dialog button').count(),Math.ceil(n/size)+1);
        for(let i=0;i<n;i+=size){
          const group=blocks.nth(i/size);
          const part=links.slice(i,i+size);
          const expected='原博：'+data[0].post+'\n\n'+part.map((l,j)=>emoji[j]+' '+l.url).join(blank?'\n\n':'\n');
          const title=n>size?'第'+'一二三'[i/size]+'组':'';
          assert.deepEqual(await group.locator('h3').allTextContents(),title?[title]:[]);
          assert.equal(await group.locator('button').innerText(),'复制'+title);
          assert.equal(await group.locator('small').first().innerText(),part.length+' 条链接');
          assert.equal(await group.locator('textarea').inputValue(),expected);
          await group.locator('button').click();
          await group.getByText(/已复制/).waitFor();
          assert.equal((await p.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),expected);
        }
      }
      await btn('取消');
      assert.deepEqual(await raw(),data);
      if(n===12){
        await btn('模板通知');
        assert.ok((await p.inputValue('#notice-text')).endsWith('1️⃣1️⃣ '+links[10].url+'\n\n1️⃣2️⃣ '+links[11].url));
        await btn('取消');
      }
    }
    const mixed=[tasks[0],tasks[1],{...tasks[2],status:'待开始'},{...tasks[3],archived:false,status:'已结束'}];
    await seed(mixed);
    const scope=status=>p.locator('[data-group='+status+'] [data-scope]').click();
    await scope('进行中');await count(2);
    await p.fill('#task-query','数据甲');
    await scope('进行中');await count(1);
    await scope('进行中');await count(2);
    await p.fill('#task-query','');
    await scope('待开始');await count(3);
    await scope('已结束');await count(4);
    await scope('进行中');await count(2);
    await p.fill('#task-query','数据甲');
    await scope('进行中');await count(3);
    await scope('进行中');await count(2);
    await p.fill('#task-query','');
    await scope('已结束');await count(1);
    await btn('取消选择');
    await card(2).locator('h2 a').click();
    await p.click('.task-actions a');
    await p.waitForSelector('#task-editor');
    assert.equal(await p.inputValue('#task-editor [name=title]'),tasks[2].title);
    await p.fill('#task-editor [name=title]','改名');
    await btn('保存修改');
    await p.waitForSelector('#generate-notice');
    assert.equal((await raw())[0].title,'改名');
    await seed(mixed);
    await scope('进行中');
    await btn('批量归档');
    assert.deepEqual((await raw()).map(t=>t.archived),[true,true,false,false]);
    await scope('待开始');
    p.once('dialog',d=>d.dismiss());
    await btn('批量删除');assert.equal((await raw()).length,4);
    p.once('dialog',d=>d.accept());
    await btn('批量删除');assert.deepEqual((await raw()).map(t=>t.id),[tasks[0].id,tasks[1].id,tasks[3].id]);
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
    assert.doesNotMatch(await card(0).innerText(),/12:01|12:10|截止/);
    await card(0).locator('h2 a').click();
    await p.click('a[href^="#tasks/edit/"]');
    await p.click('[data-work=宣传]');
    await btn('保存修改');
    await p.waitForSelector('#generate-notice');
    assert.doesNotMatch(await p.innerText('#tasks article'),/开始时间|截止时间|12:01|12:10/);
    const [edited]=await raw();
    assert.deepEqual(edited.categories,['数据','宣传']);
    for(const k of Object.keys(legacy)) if(k!=='updatedAt') assert.deepEqual(edited[k],legacy[k]);
    await p.click('#tasks a[href="#tasks"]');
    for(const c of ['数据','宣传','反黑']){
      await btn(c);
      assert.equal(await p.locator('.task-row').count(),c==='反黑'?0:1);
    }
    console.log('PASS 24 link combinations, clipboard, state selection, edit/archive/delete, cancel/confirm, archive exclusion, legacy edit and multiple filters');
    console.log('PASS desktop and touch multi-select, scroll, scoped select all, order, fallback, dedup per task, clipboard and unchanged tasks');
  } finally {await browser.close();}
};
