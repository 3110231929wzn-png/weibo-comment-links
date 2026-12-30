import { linkText } from './compose.js';
import { $, esc, copy, dialog, field, options } from './ui.js';
import { saveTasks } from './task-store.js';

const spaceKey=tool=>'weibo-comment-links:space:'+(tool?'work':'tasks');
export function spacing(tool) {
  try { return localStorage.getItem(spaceKey(tool))!=='false'; }
  catch { return true; }
}

const starter = '{任务名称}\n原博：{原帖链接}\n\n{相关链接}';

// Replace in one pass so braces in task titles and URLs remain literal.
export function renderNotice(body, {title,post,links}, blocks='', space=true) {
  const urls = [...new Set(links.map(link=>link.url))];
  const values = {
    '任务列表':blocks,
    '任务名称':title,
    '原帖链接':post,
    '相关链接':urls.join(space?'\n\n':'\n')
  };
  const source = (post ? body : body.replace(/原博：\{原帖链接\}\r?\n\r?\n/g,'')).split(/\r?\n/);
  const lines = source.map((line,index)=>{
    const heading = line.trim().match(/^(原博|原帖(?:链接)?|相关链接)\s*[:：]?$/);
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

const blockFormat = '【{任务名称}】\n原博：{原帖链接}\n\n{相关链接}';
const ordinal = new Intl.NumberFormat('zh-CN-u-nu-hanidec',{useGrouping:false});
function groupName(n) {
  const digits=ordinal.format(n);
  if(n<10) return '第'+digits+'组';
  if(n<100) return '第'+(n<20?'':digits[0])+'十'+(n%10?digits[1]:'')+'组';
  return '第'+digits+'组';
}

export function openGroups(tasks, edits=null) {
  dialog(edits?'生成文案':'生成通知',`<label>每组链接数量<select id="group-size">
    <option value="5">5 条一组</option><option value="10">10 条一组</option></select></label>
    <label class="check"><input type="checkbox" id="group-space" checked>链接之间空一行</label>
    <div id="link-groups"></div>`,[]);
  displayGroups(tasks,edits,{limit:10,spaced:spacing(edits)});
}

function displayGroups(tasks,edits,settings,body) {
  const space=$('group-space'), root=$('link-groups');
  space.checked=settings.spaced;
  const size=$('group-size');
  if(size) {
    size.value=String(settings.limit);
    size.onchange=()=>{settings.limit=Number(size.value);draw();};
  }
  const buttons=document.querySelectorAll('.notice-size button');
  for(const button of buttons) button.onclick=()=>{
    settings.limit=Number(button.dataset.size);
    draw();
  };
  function draw() {
    const limit=settings.limit;
    for(const button of buttons) button.setAttribute('aria-pressed',String(Number(button.dataset.size)===limit));
    root.replaceChildren();
    for(const task of tasks) {
      if(tasks.length>1) root.insertAdjacentHTML('beforeend','<h2>'+esc(task.title)+'</h2>');
      const urls=task.links.map(l=>l.url);
      for(let i=0;i<Math.max(urls.length,1);i+=limit) {
        const links=urls.slice(i,i+limit);
        const title=urls.length>limit?groupName(i/limit+1):'';
        const block=document.createElement('section');
        block.innerHTML=`<div class="heading"><small>${links.length} 条链接</small></div>
          <textarea aria-label="${title||'通知正文'}" rows="${Math.min(10,links.length*(space.checked?2:1)+(task.post?3:1))}" readonly></textarea>
          <div class="row"><button type="button" class="primary">复制${title}</button><small role="status"></small></div>`;
        const area=block.querySelector('textarea');
        let text=linkText(task.post,links,space.checked);
        if(body) {
          const part={...task,links:task.links.slice(i,i+limit)};
          const blockText=renderNotice(blockFormat,part,'',space.checked).text;
          const format=links.length && !/\{(相关链接|任务列表)\}/.test(body)?body+'\n\n{相关链接}':body;
          text=renderNotice(format,part,blockText,space.checked).text;
          area.readOnly=false;
          area.rows=Math.max(5,area.rows);
        }
        const original=[edits ? task.title : '', title, text].filter(Boolean).join('\n') + (edits ? '\n' : '');
        const copyButton=block.querySelector('button');
        area.value=edits?.get(original) ?? original;
        if(edits) {
          area.readOnly=false;
          const feedback=block.querySelector('[role=status]');
          const update=()=>{
            if(area.value===original) edits.delete(original);
            else edits.set(original,area.value);
            copyButton.disabled=!area.value.trim();
            feedback.textContent='';
          };
          area.oninput=update;
          update();
          for(const [label,value] of [['清空',''],['重新生成',original]]) {
            const button=document.createElement('button');
            button.type='button';
            button.textContent=label;
            button.onclick=()=>{area.value=value;update();};
            feedback.before(button);
          }
        }
        copyButton.onclick=async()=>{
          for(const message of root.querySelectorAll('[role=status]')) message.textContent='';
          const feedback=block.querySelector('[role=status]');
          try {
            await navigator.clipboard.writeText(area.value);
            feedback.textContent=title+'已复制';
          } catch {
            area.focus();
            area.select();
            feedback.textContent='请手动复制已选中的链接';
          }
        };
        root.append(block);
      }
    }
  }
  space.onchange=()=>{settings.spaced=space.checked;
    try { localStorage.setItem(spaceKey(edits),String(space.checked)); } catch {}
    draw();};
  draw();
}

export function combined(body,tasks) {
  const blocks=tasks.map(task=>renderNotice(blockFormat,task,'',spacing(false)));
  const text=blocks.map(b=>b.text).join('\n\n');
  const context=tasks.length===1 ? tasks[0] : {title:'',post:'',links:[]};
  const result=renderNotice(body,context,text).text;
  return {text:result,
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

  const settings={limit:5,spaced:spacing(false)};
  function edit(item) {
    const id = item ? item.id : crypto.randomUUID();
    dialog(!item?'新建通知模板':'编辑通知模板',
      field('name','模板名称',item?.name,{required:true})+
      field('body','模板正文','',{multiline:true,rows:8,required:true,
        hint:'可用变量：{任务名称}、{原帖链接}、{相关链接}。合并通知用 {任务列表}。'}),
      [{label:'保存模板',run:({name,body})=>{
        name=name.trim();
        if (!name || !body.trim()) throw Error('请填写模板名称和正文');
        if (library.items.some(t=>t.name===name && t.id!==id)) throw Error('模板名称已存在');
        const next = {id,name,body};
        const items = item ? library.items.map(t=>t.id===id?next:t) : [...library.items,next];
        commit(items,library.defaultId || id);
        queueMicrotask(()=>preview(id));
      }}]);
    $('modal-body').value=item?.body ?? fallback;
    $('cancel-dialog').onclick=()=>preview(item?.id);
  }

  function preview(selected=library.defaultId) {
    dialog(multiple?'生成合并通知':'生成通知',`${multiple?'':`<div class="row filters notice-size" role="group" aria-label="每组链接数量">
        <button type="button" data-size="5">5条一组</button>
        <button type="button" data-size="10">10条一组</button>
      </div>`}
      <label for="notice-choice">通知模板</label>
      <select id="notice-choice"></select>
      <div class="row notice-actions">
        <button type="button" id="notice-new">新建模板</button>
        <button type="button" id="notice-edit">编辑模板</button>
        <button type="button" id="notice-default">设为默认</button>
        <button type="button" id="notice-delete" class="danger">删除模板</button>
      </div>
      ${multiple?`<div id="missing-list"  hidden><p>此模板缺少 {任务列表}。可切换模板，或将所选任务追加到正文末尾。</p>
        <button type="button" id="append-list">追加任务列表并生成</button></div>
      <label for="notice-text">通知正文（可修改）</label>
      <textarea id="notice-text" rows="9"></textarea>
      `:`<label class="check"><input type="checkbox" id="group-space">链接之间空一行</label>
      <div id="link-groups"></div>`}
      <small id="notice-info"></small>`,
      multiple?[{label:'复制通知',run:()=>{
        const text=$('notice-text').value;
        if (!text.trim()) throw Error('请先填写通知内容');
        copy(text);
      }}]:[]);
    const choice=$('notice-choice');
    const current=()=>library.items.find(t=>t.id===choice.value);
    function refreshOptions(id) {
      const pairs=library.items.map(t=>[t.id,t.name+(t.id===library.defaultId?'（默认）':'')]);
      if (multiple) pairs.push(['','基础合并格式']);
      choice.innerHTML=options(pairs.length?pairs:[['','基础格式']],id);
      choice.disabled=!pairs.length;
      for(const action of ['edit','delete','default']) $('notice-'+action).disabled=!current();
      $('notice-default').disabled=!current() || choice.value===library.defaultId;
    }
    function generate(id) {
      refreshOptions(id);
      const body=current()?.body ?? fallback;
      if (!multiple) {
        const task=tasks[0];
        const links=[...new Map(task.links.map(link=>[link.url,link])).values()];
        const removed=task.links.length-links.length;
        $('notice-info').textContent=removed?'本次已去除 '+removed+' 条重复链接。':'';
        return displayGroups([{...task,links}],null,settings,body);
      }
      const missing= !body.includes('{任务列表}');
      $('missing-list').hidden=!missing;
      $('notice-text').disabled=missing;
      $('dialog-buttons').querySelector('[type=submit]').disabled=missing;
      if (missing) {
        $('notice-text').value='';
        $('notice-info').textContent='';
        $('append-list').onclick=()=>{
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
      const {text,removed}=combined(body,tasks);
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
