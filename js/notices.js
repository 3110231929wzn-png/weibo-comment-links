import { $, copy, dialog, field, options } from './ui.js';
import { saveTasks } from './task-store.js';

const starter = '{任务名称}\n原帖：{原帖链接}\n{相关链接}';

// Replace in one pass so braces in task titles and URLs remain literal.
export function renderNotice(body, {title,post,links}, blocks='') {
  const urls = [...new Set(links.map(link=>link.url))];
  const values = {
    '任务列表':blocks,
    '任务名称':title,
    '原帖链接':post,
    '相关链接':urls.map((url,i)=>`${i+1}. ${url}`).join('\n')
  };
  const source = body.split(/\r?\n/);
  const lines = source.map((line,index)=>{
    const heading = line.trim().match(/^(原帖(?:链接)?|相关链接)\s*[:：]?$/);
    if (heading) {
      const key = heading[1]==='相关链接' ? '相关链接' : '原帖链接';
      if (!values[key] && source[index+1]?.trim()===`{${key}}`) return null;
    }
    const single = line.match(/^\s*(?:[^{}:：]+[:：]\s*)?\{(任务名称|原帖链接|相关链接|任务列表)\}\s*$/);
    if (single && !values[single[1]]) return null;
    return line.replace(/\{(任务名称|原帖链接|相关链接|任务列表)\}/g,(_,key)=>values[key] || '').trimEnd();
  });
  return {text:lines.filter(line=>line!==null).join('\n').replace(/\n{3,}/g,'\n\n').trim(),removed:links.length-urls.length};
}

const blockFormat = '【{任务名称}】\n原帖：{原帖链接}\n相关链接：\n{相关链接}';
function number(n) {
  return n===10?'🔟':String(n).split('').map(d=>d+'️⃣').join('');
}

export function combined(body,tasks,size=5,space=true) {
  const blocks=tasks.map(task=>renderNotice(blockFormat,task));
  const text=blocks.map((b,i)=>{
    const separator=i===0?'':space && i%size===0?'\n\n':'\n';
    return separator+number(i+1)+' '+b.text;
  }).join('');
  const context=tasks.length===1 ? tasks[0] : {title:'',post:'',links:[]};
  const result=renderNotice(body,context,text).text;
  return {text:body.includes('{任务列表}') || !result ? result : number(1)+' '+result,
    removed:blocks.reduce((sum,b)=>sum+b.removed,0)};
}

export function openNotices(snapshot, input) {
  const tasks=Array.isArray(input)?input:[input];
  const multiple=tasks.length>1;
  const fallback=multiple?'{任务列表}':starter;
  let library = snapshot.notices || {items:[],defaultId:null};
  function commit(items,defaultId) {
    const next={items,defaultId};
    snapshot.raw=saveTasks(snapshot,snapshot.tasks,next);
    snapshot.notices=library=next;
  }

  function edit(item,duplicate=false) {
    const id = !duplicate && item ? item.id : crypto.randomUUID();
    dialog(!item?'新建通知模板':duplicate?'复制通知模板':'编辑通知模板',
      field('name','模板名称',duplicate?item.name+' 副本':item?.name,{required:true})+
      field('body','模板正文','',{multiline:true,rows:8,required:true,
        hint:'可用变量：{任务名称}、{原帖链接}、{相关链接}。合并通知用 {任务列表}。'}),
      [{label:'保存模板',run:({name,body})=>{
        name=name.trim();
        if (!name || !body.trim()) throw Error('请填写模板名称和正文');
        if (library.items.some(t=>t.name===name && t.id!==id)) throw Error('模板名称已存在');
        const next = {id,name,body};
        const items = item && !duplicate ? library.items.map(t=>t.id===id?next:t) : [...library.items,next];
        commit(items,library.defaultId || id);
        queueMicrotask(()=>preview(id));
      }}]);
    $('modal-body').value=item?.body ?? fallback;
    $('cancel-dialog').onclick=()=>preview(item?.id);
  }

  function preview(selected=library.defaultId) {
    dialog(multiple?'生成合并通知':'生成通知',`<label for="notice-choice">通知模板</label>
      <select id="notice-choice"></select>
      <div class="row notice-actions">
        <button type="button" id="notice-new">新建模板</button>
        <button type="button" id="notice-edit">编辑模板</button>
        <button type="button" id="notice-clone">复制模板</button>
        <button type="button" id="notice-default">设为默认</button>
        <button type="button" id="notice-delete" class="danger">删除模板</button>
      </div>
      <div id="missing-list" hidden><p>此模板缺少 {任务列表}。可切换模板，或将所选任务追加到正文末尾。</p>
        <button type="button" id="append-list">追加任务列表并生成</button></div>
      <label>每组任务数量<select id="group-size"><option value="5">5 条一组</option><option value="10">10 条一组</option></select></label>
      <label class="row"><input type="checkbox" id="group-space" checked>组与组之间空一行</label>
      <label for="notice-text">通知正文（可修改）</label>
      <textarea id="notice-text" rows="9"></textarea>
      <small id="notice-info"></small>`,
      [{label:'复制通知',run:()=>{
        const text=$('notice-text').value;
        if (!text.trim()) throw Error('请先填写通知内容');
        copy(text);
      }}]);
    const choice=$('notice-choice');
    const current=()=>library.items.find(t=>t.id===choice.value);
    function refreshOptions(id) {
      const pairs=library.items.map(t=>[t.id,t.name+(t.id===library.defaultId?'（默认）':'')]);
      if (multiple) pairs.push(['','基础合并格式']);
      choice.innerHTML=options(pairs.length?pairs:[['','基础格式']],id);
      choice.disabled=!pairs.length;
      for(const action of ['edit','clone','delete','default']) $('notice-'+action).disabled=!current();
      $('notice-default').disabled=!current() || choice.value===library.defaultId;
    }
    function generate(id) {
      refreshOptions(id);
      const body=current()?.body ?? fallback;
      const missing=multiple && !body.includes('{任务列表}');
      $('missing-list').hidden=!missing;
      $('notice-text').disabled=missing;
      $('dialog-buttons').querySelector('[type=submit]').disabled=missing;
      $('group-size').disabled=$('group-space').disabled=missing;
      if (missing) {
        $('notice-text').value='';
        $('notice-info').textContent='';
        $('append-list').onclick=()=>{
          $('group-size').disabled=$('group-space').disabled=false;
          $('missing-list').hidden=true;
          $('notice-text').disabled=false;
          $('dialog-buttons').querySelector('[type=submit]').disabled=false;
          fill(body+'\n\n{任务列表}');
        };
        return;
      }
      fill(body);
    }
    function fill(body) {
      const size=$('group-size'), space=$('group-space');
      size.onchange=space.onchange=()=>fill(body);
      const {text,removed}=combined(body,tasks,Number(size.value),space.checked);
      $('notice-text').value=text;
      $('notice-info').textContent=(removed?'本次已去除 '+removed+' 条重复链接。':'')+'仅修改本次通知，不影响任务或模板。';
    }
    function manage(run) {
      try { run(); }
      catch(error) {
        $('dialog-error').hidden=false;
        $('dialog-error').textContent=error.message;
      }
    }
    generate(selected);
    choice.onchange=()=>generate(choice.value);
    $('notice-new').onclick=()=>edit();
    $('notice-edit').onclick=()=>edit(current());
    $('notice-clone').onclick=()=>edit(current(),true);
    $('notice-default').onclick=()=>manage(()=>{
      const id=choice.value;
      commit(library.items,id);
      refreshOptions(id);
    });
    $('notice-delete').onclick=()=>manage(()=>{
      const {id,name}=current();
      if (!confirm('确定删除通知模板「'+name+'」？')) return;
      const items=library.items.filter(t=>t.id!==id);
      commit(items,id===library.defaultId ? items[0]?.id ?? null : library.defaultId);
      generate(library.defaultId);
    });
  }
  preview();
}
