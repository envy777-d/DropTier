'use strict'
const $=s=>document.querySelector(s), el=(tag,txt='',cls='')=>{
  const n=document.createElement(tag); n.className=cls; n.textContent=txt; return n
}
function btn(text,action,cls=''){
  const b=el('button',text,cls); b.onclick=action;return b
}
const home=$('#home'),editor=$('#editor'),login=$('#login'),options=$('#options'),q=$('#q'),results=$('#results'),board=$('#board')
let db,project,key,tracks=[],pending=Promise.resolve(),toastTimeout,drag,dirty=false
function toast(text){
  clearTimeout(toastTimeout);$('#toast').textContent=text;$('#toast').hidden=false
  toastTimeout=setTimeout(()=>$('#toast').hidden=true,3000)
}
function store(table,method,...args){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(table,method.startsWith('get')?'readonly':'readwrite')
    const req=tx.objectStore(table)[method](...args)
    tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error)
  })
}
const openDB=indexedDB.open('DropTier',1)
openDB.onupgradeneeded=()=>['projects','audio'].forEach(n=>openDB.result.createObjectStore(n))
openDB.onsuccess=()=>{db=openDB.result;boot()}
openDB.onerror=()=>toast('Не удалось открыть локальную базу')
const random=n=>crypto.getRandomValues(new Uint8Array(n)), subtle=crypto.subtle
async function derive(pin,salt){
  const base=await subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveKey'])
  return subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function seal(k,data){
  const iv=random(12)
  return {iv,data:await subtle.encrypt({name:'AES-GCM',iv},k,data)}
}
const decrypt=(k,v)=>subtle.decrypt({name:'AES-GCM',iv:v.iv},k,v.data)
function save(){
  const p=project,k=key,snapshot=new TextEncoder().encode(JSON.stringify(tracks))
  dirty=true;$('#status').textContent='Сохранение…'
  const task=pending=pending.then(async()=>{
    const box=await seal(k,snapshot)
    const row={...p,box,time:Date.now(),revision:crypto.randomUUID(),audio:JSON.parse(new TextDecoder().decode(snapshot)).filter(t=>t.local).map(t=>t.id)}
    await store('projects','put',row,p.id)
    p.revision=row.revision;p.audio=row.audio
    scheduleSync()
    if(task===pending){dirty=false;$('#status').textContent='Сохранено ✓'}
    return true
  }).catch(()=>{$('#status').textContent='Ошибка записи';toast('Не удалось сохранить. Проверь свободное место.');return false})
  return task
}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true}}
$('#save').onclick=async()=>{if(await save())toast('Проект сохранён')}
function drawer(show){$('aside').hidden=$('#shade').hidden=!show}
$('#menu').onclick=()=>drawer(true)
$('#dismiss').onclick=$('#shade').onclick=()=>drawer(false)
function choices(title,items){
  const line=el('div','','line');line.append(el('h2',title),btn('×',()=>options.close()))
  options.replaceChildren(line,...items.map(([name,fn])=>btn(name,()=>{options.close();fn()})))
  options.showModal()
}
let total=0
async function list(){
  const all=await numbered()
  total=all.length;$('#total').textContent=total;$('#nav').replaceChildren();$('#projects').replaceChildren()
  if(!total)$('#projects').append(el('div','Здесь появятся твои сохранённые тир-листы','empty'))
  for(const p of all){
    const enter=()=>ask(p),row=el('div','','project'),info=btn('',enter,'info')
    info.append(el('b',p.name),el('small','PIN  •  '+new Date(p.time).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})))
    row.append(el('div','♫','badge'),info,btn('⋯',()=>choices(p.name,[['Открыть',enter],['Забыть вход на этом устройстве',async()=>{await store('audio','delete','key-'+p.id);toast('При следующем входе потребуется PIN')}]])))
    $('#projects').append(row);$('#nav').append(btn(p.name,enter))
  }
}
async function leave(){
  if(!project)return true
  editor.inert=true;const saved=dirty?await save():await pending;editor.inert=false
  if(!saved||dirty)return false
  stop();clearSearch();tracks=[];drag=null;key=project=null;board.replaceChildren();$('#heading').textContent=''
  $('#sync').hidden=false;$('#actions').hidden=editor.hidden=true;home.hidden=false;options.replaceChildren()
  await list();scheduleSync();$('main').scrollTo(0,0);return true
}
$('#exit').onclick=leave
document.querySelectorAll('.new').forEach(b=>b.onclick=()=>ask())
$('#cancel').onclick=()=>login.close()
let attempt=0
login.onclose=()=>{attempt++;$('form').reset();$('form').onsubmit=null}
async function unlock(item,k,name,data){
  const p=item.box
  project={id:item.id,salt:item.salt,name,num:item.num||total+1,created:item.created||Date.now(),revision:item.revision,audio:item.audio}
  key=k;tracks=data
  if(login.open)login.close()
  $('main').scrollTo(0,0);$('#sync').hidden=home.hidden=true;editor.hidden=$('#actions').hidden=false
  $('#heading').textContent=project.name;render()
  if(!p||!item.revision||!item.audio)save();else $('#status').textContent='Сохранено ✓'
  if(!matchMedia('(pointer:coarse)').matches)q.focus()
}
async function ask(p){
  drawer(false)
  if(project?.id===p?.id&&p)return
  if(syncing)await syncing
  if(!await leave())return
  if(p){
    p=await store('projects','get',p.id)
    const saved=await store('audio','get','key-'+p.id)
    if(saved){
      try{
        const data=JSON.parse(new TextDecoder().decode(await decrypt(saved,p.box)))
        return unlock(p,saved,p.name,data)
      }catch{await store('audio','delete','key-'+p.id)}
    }
  }
  const pin=$('#pin'),repeat=$('#repeat'),submit=$('#submit')
  const name=p?p.name:'Проект №'+(total+1)
  repeat.hidden=!!p;repeat.required=!p
  $('#caption').textContent=name
  $('#note').textContent=p?'Введи PIN один раз. Это устройство запомнит вход.':'Это устройство запомнит вход. Сохрани PIN для других устройств.'
  $('#error').textContent='';submit.textContent=p?'Открыть':'Создать проект';submit.disabled=false
  login.showModal();pin.select()
  $('form').onsubmit=async e=>{
    e.preventDefault()
    if(!p&&pin.value!==repeat.value)return $('#error').textContent='Коды не совпадают'
    submit.disabled=true;const request=++attempt
    const item=p||{id:crypto.randomUUID(),salt:random(16)}
    try{
      const k=await derive(pin.value,item.salt)
      const data=p?JSON.parse(new TextDecoder().decode(await decrypt(k,p.box))):[]
      if(!login.open||attempt!==request)return
      await store('audio','put',k,'key-'+item.id).catch(()=>toast('Вход не запомнился'))
      if(login.open&&attempt===request)await unlock(item,k,name,data)
    }catch{if(attempt!==request)return;$('#error').textContent='Неверный PIN или повреждённый проект';pin.select()}
    finally{if(attempt===request)submit.disabled=false}
  }
}
const levels=['S','A','B','C','D','F',''],colors=['#ff858d','#ffb374','#ffe487','#a6ed92','#83cbff','#b99aff']
const desktop=location.hostname==='droptier.invalid'
const proxy=url=>(desktop?'/~':'/music?src=')+encodeURIComponent(url)
function tile(t,mini=false){
  const n=el('div','♫','tile');n.title=t.title+' — '+t.artist;n.dataset.id=t.id
  if(t.art){
    const img=el('img');img.draggable=false;img.alt='';img.src=t.art.startsWith('data:image/')?t.art:proxy(t.art)
    img.onerror=()=>img.remove();n.append(img)
  }
  const playButton=btn('▶',()=>play(t),'play');playButton.setAttribute('aria-label','Слушать '+n.title);n.append(playButton)
  if(!mini){
    n.draggable=true;playButton.draggable=true
    n.ondragstart=e=>{drag=t;e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='move'}
    n.ondragend=()=>{drag=null;unmark()}
    const more=()=>choices(t.title,[...levels.map(l=>[l?'Уровень '+l:'Без оценки',()=>move(t,l)]),['Удалить из проекта',async()=>{
      tracks=tracks.filter(x=>x!==t);if(current===t.id)stop();render()
      if(await save()&&t.local&&!code())await store('audio','delete',t.id)
    }]])
    touchDrag(n,t);n.append(btn('⋯',more,'dots'));n.oncontextmenu=e=>{e.preventDefault();more()}
  }
  return n
}
function move(t,l,before){
  if(!tracks.includes(t)||before===t)return
  t.rank=l;tracks.splice(tracks.indexOf(t),1)
  tracks.splice(before?tracks.indexOf(before):tracks.length,0,t);render();save()
}
function unmark(){document.querySelectorAll('.over').forEach(n=>n.classList.remove('over'))}
function render(){
  $('#count').textContent='В рейтинге '+tracks.filter(t=>t.rank).length+' / '+tracks.length
  const first=!board.children.length
  board.replaceChildren()
  levels.forEach((l,i)=>{
    const row=el('div','','row'),zone=el('div','','zone'),songs=tracks.filter(t=>t.rank===l)
    if(first)row.style.animationDelay=i*.045+'s';else row.style.animation='none'
    if(l){
      row.style.setProperty('--color',colors[i]);row.append(el('div',l,'rank'),zone,el('small',songs.length))
    }else{
      board.append(el('h2','Без оценки  ·  '+songs.length));row.classList.add('pool');row.append(zone)
      if(!songs.length)zone.append(el('small',tracks.length?'Перетащи сюда трек, чтобы снять оценку':'Добавь песню через поиск или загрузи файл. Перетащи обложку на нужный уровень.'))
    }
    for(const t of songs)zone.append(tile(t))
    row.dataset.level=l
    row.ondragover=e=>{if(drag){e.preventDefault();unmark();row.classList.add('over')}}
    row.ondrop=e=>{e.preventDefault();const id=e.target.closest('.tile')?.dataset.id;move(drag,l,songs.find(t=>t.id===id));drag=null;unmark()}
    board.append(row)
  })
  mark()
}
let queryTimer,version=0
function clearSearch(){version++;clearTimeout(queryTimer);q.value='';results.hidden=true;results.replaceChildren()}
$('#clear').onclick=()=>{clearSearch();q.focus()}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search'))results.hidden=true})
document.onkeydown=e=>{if(e.key==='Escape'){results.hidden=true;drawer(false);stop()}}
async function api(path){
  const r=await fetch(proxy('https://api.deezer.com/'+path))
  if(!r.ok)throw Error()
  const data=await r.json();if(data.error)throw Error();return data
}
q.onfocus=()=>{if(q.value.trim())q.oninput()}
q.oninput=()=>{
  const v=++version,term=q.value.trim();clearTimeout(queryTimer)
  if(!term){clearSearch();return}
  results.hidden=false;results.replaceChildren(el('div','Ищем…','hit'))
  queryTimer=setTimeout(async()=>{
    try{
      const {data}=await api('search?limit=24&q='+encodeURIComponent(term))
      if(v!==version)return
      results.replaceChildren()
      for(const song of data){
        const t={id:String(song.id),title:song.title,artist:song.artist.name,art:song.album.cover_medium,rank:''}
        const row=el('div','','hit'),info=el('div','','info')
        info.append(el('b',t.title),el('small',t.artist+' · '+song.album.title))
        const add=btn(tracks.some(x=>x.id===t.id)?'✓':'＋',()=>{
          if(!tracks.some(x=>x.id===t.id)){tracks.push(t);render();save();add.textContent='✓';toast('Добавлено в «Без оценки»')}
          else toast('Этот трек уже в проекте')
        })
        add.title='Добавить';info.onclick=()=>add.click();info.style.cursor='pointer'
        row.append(tile(t,true),info,add);results.append(row)
      }
      if(!data.length)results.append(el('div','Ничего не найдено. Попробуй другое название.','hit'))
      mark()
    }catch{if(v===version)results.replaceChildren(el('div','Каталог Deezer недоступен. Проверь интернет или добавь файл.','hit'))}
  },340)
}
// Measure bass and broadband energy in 200 ms windows, then compare
// each sustained peak with the preceding two seconds.
function highlight(buffer){
  const x=buffer.getChannelData(0),step=Math.round(buffer.sampleRate/5)
  const a=1-Math.exp(-2*Math.PI*155/buffer.sampleRate)
  const bins=[];let bass=0
  for(let i=0;i<x.length;i+=step){
    let sum=0
    for(let j=i;j<Math.min(x.length,i+step);j++){
      bass+=a*(x[j]-bass);sum+=x[j]*x[j]+3*bass*bass
    }
    bins.push(Math.sqrt(sum/step))
  }
  const mean=(i,n)=>bins.slice(i,i+n).reduce((s,v)=>s+v,0)/n
  let best=-1,at=0
  for(let i=12;i+25<bins.length;i++){
    const after=mean(i,15),before=mean(i-10,10)
    const score=after+1.25*(after-before)+.32*mean(i,25)
    if(score>best){best=score;at=i/5-2.4}
  }
  return Math.max(0,Math.min(buffer.duration-13,at))
}
let ctx,source,current,serial=0,raf
const footer=$('footer'),volume=$('#volume')
let gain
function audio(){
  if(!ctx){ctx=new AudioContext();gain=ctx.createGain();gain.connect(ctx.destination);volume.oninput()}
  ctx.resume();return ctx
}
volume.oninput=()=>{if(gain)gain.gain.value=volume.value/100}
function mark(){
  document.querySelectorAll('.tile').forEach(n=>{
    const active=n.dataset.id===current
    n.classList.toggle('playing',active);n.querySelector('.play').textContent=active?'■':'▶'
  })
}
function stop(){
  serial++;cancelAnimationFrame(raf);if(source){source.onended=null;source.stop();source.disconnect();source=null}
  footer.hidden=true;current=null;mark();$('#now').textContent=''
}
$('#stop').onclick=stop
async function play(t){
  const same=current===t.id;stop();if(same)return
  const token=serial;current=t.id;mark();footer.hidden=false;$('#now').textContent=t.artist+' — '+t.title
  $('#timer').textContent='Анализ…';$('progress').removeAttribute('value')
  try{
    const ac=audio()
    let raw
    if(t.local)raw=await decrypt(key,await readAudio(t.id))
    else{
      const song=await api('track/'+t.id)
      if(!song.preview)throw Error()
      const r=await fetch(proxy(song.preview));if(!r.ok)throw Error()
      raw=await r.arrayBuffer()
    }
    if(token!==serial)return
    const buffer=await ac.decodeAudioData(raw)
    if(token!==serial)return
    const offset=t.offset??highlight(buffer),len=Math.min(13,buffer.duration-offset)
    source=ac.createBufferSource();source.buffer=buffer
    const fade=ac.createGain(),start=ac.currentTime
    fade.gain.setValueAtTime(0,start).linearRampToValueAtTime(1,start+Math.min(.08,len/3))
      .setValueAtTime(1,start+len-Math.min(.5,len/3)).linearRampToValueAtTime(0,start+len)
    source.connect(fade).connect(gain);source.onended=()=>{if(token===serial)stop()}
    source.start(start,offset,len)
    function tick(){
      const d=Math.min(len,ac.currentTime-start)
      $('progress').value=d/len;$('#timer').textContent=Math.floor(d)+' / '+Math.ceil(len)+' с'
      raf=requestAnimationFrame(tick)
    }
    tick()
  }catch{if(token===serial){stop();toast(t.local?'Не удалось открыть файл':'Превью недоступно. Попробуй другую версию песни.')}}
}
// Read attached pictures from common MP3 ID3v2.3 and v2.4 tags.
function picture(raw){
  const x=new Uint8Array(raw),view=new DataView(raw)
  if(x[0]!==73||x[1]!==68||x[2]!==51)return ''
  const sync=i=>x[i]*2097152+x[i+1]*16384+x[i+2]*128+x[i+3]
  for(let i=10;i+10<Math.min(x.length,sync(6)+10);){
    const size=x[3]===4?sync(i+4):view.getUint32(i+4)
    if(!size||size>x.length-i-10)break
    if(view.getUint32(i)===0x41504943){
      const end=i+10+size
      for(let j=i+11;j<end-3;j++){
        const jpg=x[j]===255&&x[j+1]===216&&x[j+2]===255
        if(jpg||view.getUint32(j)===0x89504e47){
          if(end-j>3000000)return ''
          let s=''
          for(let k=j;k<end;k+=8192)s+=String.fromCharCode(...x.subarray(k,Math.min(k+8192,end)))
          return 'data:image/'+(jpg?'jpeg':'png')+';base64,'+btoa(s)
        }
      }
    }
    i+=size+10
  }
  return ''
}
$('#upload').onclick=()=>$('#files').click()
$('#files').onchange=async e=>{
  const files=Array.from(e.target.files),p=project,k=key,ac=audio();e.target.value=''
  $('#upload').disabled=true
  for(const f of files){
    if(project!==p)break
    try{
      if(f.size>60000000){toast('Лимит одного файла — 60 МБ');continue}
      $('#upload').textContent='Анализ трека…'
      const raw=await f.arrayBuffer(),art=picture(raw)
      const offset=highlight(await ac.decodeAudioData(raw.slice(0)))
      const id=crypto.randomUUID(),box=await seal(k,raw)
      if(project!==p)break
      await store('audio','put',box,id)
      if(project!==p){await store('audio','delete',id);break}
      tracks.push({id,local:true,rank:'',offset,art,title:f.name.replace(/\.[^.]+$/,''),artist:'С компьютера'})
      render();await save()
    }catch{toast('Не удалось импортировать файл. Проверь формат и место на диске.')}
  }
  $('#upload').disabled=false;$('#upload').textContent='↑ Файлы'
}

function touchDrag(node,t){
  let start,ghost,target,locked=false
  node.addEventListener('click',e=>{if(locked){e.preventDefault();e.stopPropagation()}},true)
  node.onpointerdown=e=>{
    if(e.pointerType==='mouse'||e.target.closest('.dots'))return
    start=[e.clientX,e.clientY];node.setPointerCapture(e.pointerId)
  }
  node.onpointermove=e=>{
    if(!start)return
    const {clientX:x,clientY:y}=e
    if(!ghost&&Math.hypot(x-start[0],y-start[1])<9)return
    if(!ghost){ghost=node.cloneNode(true);ghost.classList.add('ghost');document.body.append(ghost);locked=true}
    ghost.style.left=x+'px';ghost.style.top=y+'px'
    const main=$('main'),r=main.getBoundingClientRect()
    if(y<r.top+60)main.scrollTop-=15
    if(y>r.bottom-60)main.scrollTop+=15
    target=document.elementFromPoint(x,y);unmark();target?.closest('.row')?.classList.add('over')
  }
  node.onpointercancel=node.onpointerup=e=>{
    if(!start)return
    start=null;unmark()
    if(ghost){
      ghost.remove();ghost=null;setTimeout(()=>locked=false,300)
      const row=target?.closest('.row')
      if(row&&e.type==='pointerup')move(t,row.dataset.level,tracks.find(x=>x.id===target.closest('.tile')?.dataset.id))
    }else if(e.type==='pointerup'){locked=true;play(t);setTimeout(()=>locked=false,300)}
  }
}
const bulk=$('#bulk'),lines=$('#lines'),summary=$('#summary'),meter=$('#bulkProgress')
let running=false,cancelled=false
function openBulk(text){
  clearSearch();if(text)lines.value=text
  summary.textContent='';meter.hidden=true;bulk.showModal();lines.focus()
}
$('#batch').onclick=()=>openBulk()
q.onpaste=e=>{
  const value=e.clipboardData.getData('text')
  if(value.trim().match(/[\n\r]/)){e.preventDefault();openBulk(value);runBatch()}
}
$('#bulkClose').onclick=()=>bulk.close()
bulk.oncancel=e=>{if(running)e.preventDefault()}
$('#abort').onclick=()=>{cancelled=true}
$('#run').onclick=runBatch
function clean(s){return s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
function matchTrack(input,found){
  const query=clean(input)
  const words=new Set(query.split(' '))
  let score=0,pick
  for(const song of found){
    const artist=clean(song.artist.name),title=clean(song.title)
    if(!artist||!title)continue
    const parts=new Set((artist+' '+title).split(' '))
    let common=0
    for(const word of parts)if(words.has(word))common++
    let s=2*common/(parts.size+words.size)
    if(query===artist+' '+title||query===title+' '+artist)s=2
    if(s>score&&s>=.78&&artist.split(' ').some(w=>words.has(w))&&title.split(' ').some(w=>words.has(w))){pick=song;score=s}
  }
  return pick
}
async function runBatch(){
  if(running)return
  const input=lines.value.split(/\r?\n/).map(s=>s.trim().replace(/^(?:\d+[.)]\s+|[-•]\s+)/,'')).filter(Boolean)
  if(!input.length){summary.textContent='Вставь список треков';return}
  running=true;cancelled=false;meter.hidden=$('#abort').hidden=false;meter.max=input.length;meter.value=0
  $('#run').disabled=lines.disabled=$('#bulkClose').disabled=true
  const seen=new Set(),failed=[]
  let added=0,skipped=0,errors=0
  for(const line of input){
    if(cancelled){failed.push(line);continue}
    summary.textContent=(meter.value+1)+' из '+input.length+' · '+line
    if(seen.has(clean(line))){skipped++;meter.value++;continue}
    try{
      const query=line.replace(/\s+[-–—|]\s+|\t/g,' ')
      const {data}=await api('search?limit=12&q='+encodeURIComponent(query))
      const song=matchTrack(line,data)
      if(!song)failed.push(line)
      else{
        seen.add(clean(line))
        const id=String(song.id)
        if(tracks.some(t=>t.id===id))skipped++
        else{
          tracks.push({id,title:song.title,artist:song.artist.name,art:song.album.cover_medium,rank:''});added++
          if(added%5===0)await save()
        }
      }
    }catch{failed.push(line);errors++}
    meter.value++
    await new Promise(r=>setTimeout(r,170))
  }
  render();const ok=await save()
  lines.value=failed.join('\n')
  summary.textContent='Добавлено '+added+' · Повторов '+skipped+' · Осталось '+failed.length+(errors?' · Ошибок сети '+errors:'')+(failed.length?'. Исправь оставшиеся строки и повтори.':'')+(!ok?' Не удалось сохранить!':'')
  running=false;$('#run').disabled=lines.disabled=$('#bulkClose').disabled=false;$('#abort').hidden=true
}

// Pairing secrets stay on the user's devices. The server receives a derived
// access token and an encrypted index of already PIN-encrypted projects.
const host=desktop?'https://droptier.velvetyhawthorn17.chatgpt.site':''
const code=()=>localStorage.getItem('drop-link')
const hex=x=>Array.from(new Uint8Array(x),v=>v.toString(16).padStart(2,'0')).join('')
const bytes=s=>new Uint8Array(s.match(/../g).map(p=>parseInt(p,16)))
const utf=s=>new TextEncoder().encode(s)
function encode(x){
  const arr=new Uint8Array(x);let out=''
  for(let i=0;i<arr.length;i+=8192)out+=String.fromCharCode(...arr.subarray(i,i+8192))
  return btoa(out)
}
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const pack=p=>({...p,salt:encode(p.salt),box:{iv:encode(p.box.iv),data:encode(p.box.data)}})
const unpack=p=>({...p,salt:decode(p.salt),box:{iv:decode(p.box.iv),data:decode(p.box.data).buffer}})
const bin=b=>new Blob([b.iv,b.data],{type:'application/octet-stream'})
const split=b=>({iv:new Uint8Array(b.slice(0,12)),data:b.slice(12)})
async function remote(secret,suffix='',body,version){
  const headers={'X-Drop-Key':hex(await subtle.digest('SHA-256',utf(secret))).slice(0,32)}
  if(version)headers['X-Version']=version
  const r=await fetch(host+'/vault'+suffix,{headers,method:body?'POST':'GET',body,cache:'no-store',signal:AbortSignal.timeout(body?90000:20000)})
  if(!r.ok&&r.status!==404&&r.status!==409)throw Error('Сервер недоступен ('+r.status+')')
  return r
}
async function readAudio(id){
  let a=await store('audio','get',id)
  if(!a&&code()){
    const r=await remote(code(),'/'+id)
    if(!r.ok)throw Error()
    a=split(await r.arrayBuffer());await store('audio','put',a,id)
  }
  return a
}
async function numbered(){
  const all=(await store('projects','getAll')).sort((a,b)=>(a.num||Infinity)-(b.num||Infinity)||(a.created||a.time)-(b.created||b.time)||a.id.localeCompare(b.id))
  for(let i=0;i<all.length;i++){
    const p=all[i],name='Проект №'+(i+1)
    if(p.num!==i+1||p.name!==name||!p.revision){
      p.name=name;p.num=i+1;p.created??=p.time;p.revision??=crypto.randomUUID()
      await store('projects','put',p,p.id)
    }
  }
  return all
}
let syncing=null,syncTimer,again=false
const pair=$('#pair'),field=$('#code')
function state(msg){
  $('#cloudState').textContent=$('#syncStatus').textContent=msg
  if(project&&!dirty)$('#status').textContent=msg
}
function scheduleSync(){
  if(!code())return
  clearTimeout(syncTimer);syncTimer=setTimeout(()=>sync(),850)
}
async function pull(secret){
  const k=await subtle.importKey('raw',bytes(secret),'AES-GCM',false,['encrypt','decrypt'])
  const r=await remote(secret)
  if(r.status===404)return {k,rows:[],version:null}
  const data=await decrypt(k,split(await r.arrayBuffer()))
  return {k,rows:JSON.parse(new TextDecoder().decode(data)).map(unpack),version:r.headers.get('X-Version')}
}
async function reconcile(secret,mode){
  state('Синхронизация…')
  const {k,rows,version}=await pull(secret)
  if(!version&&mode!=='create')throw Error('Код не найден. Проверь код и подключение.')
  if(mode==='create'&&version)throw Error('Создай другой код')
  const local=await store('projects','getAll')
  const merged=new Map(rows.map(p=>[p.id,p]))
  let push=!version,conflict=false,refresh=false
  const base=id=>'base-'+secret.slice(0,8)+'-'+id
  for(const p of local){
    const other=merged.get(p.id),prev=localStorage.getItem(base(p.id))
    if(other?.revision===p.revision)continue
    if(other&&prev===p.revision){
      if(project?.id===p.id){refresh=true;continue}
      const latest=await store('projects','get',p.id)
      if(latest.revision!==p.revision){again=true;return}
    }else{
      if(other&&other.revision!==prev){
        const copy={...other,id:crypto.randomUUID(),num:rows.length+local.length+1}
        merged.set(copy.id,copy);conflict=true
      }
      merged.set(p.id,p);push=true
      for(const id of p.audio||[]){
        if(localStorage.getItem(base(id)))continue
        const audioBox=await store('audio','get',id)
        if(audioBox){
          const sent=await remote(secret,'/'+id,bin(audioBox))
          if(!sent.ok&&sent.status!==409)throw Error('Не загружен аудиофайл')
          localStorage.setItem(base(id),'1')
        }
      }
    }
  }
  const next=Array.from(merged.values()).sort((a,b)=>a.num-b.num||a.created-b.created||a.id.localeCompare(b.id))
  next.forEach((p,i)=>{if(p.num!==i+1)push=true;p.num=i+1;p.name='Проект №'+(i+1)})
  if(push){
    const body=bin(await seal(k,utf(JSON.stringify(next.map(pack)))))
    if(body.size>16000000)throw Error('Общий размер списка с обложками превышает 16 МБ')
    const result=await remote(secret,'',body,version)
    if(!result.ok){if(mode)throw Error('Повтори подключение');again=true;return}
  }
  if(mode)localStorage.setItem('drop-link',secret)
  for(const p of next){
    const old=local.find(x=>x.id===p.id)
    if(project?.id===p.id&&refresh)continue
    if(!old||old.revision!==p.revision||old.num!==p.num){
      const latest=await store('projects','get',p.id)
      if(latest?.revision!==old?.revision){again=true;continue}
      await store('projects','put',p,p.id)
    }
    localStorage.setItem(base(p.id),p.revision)
  }
  if(!project)await list()
  $('#sync').textContent='⇄ Устройства'
  state(conflict?'Обе версии сохранены отдельно':refresh?'Есть изменения. Выйди в проекты для обновления':'Синхронизировано ✓')
}
function sync(secret=code(),mode=''){
  if(!secret)return Promise.resolve()
  if(syncing){again=true;return syncing}
  again=false
  syncing=reconcile(secret,mode).catch(e=>state('Не синхронизировано · '+e.message)).finally(()=>{
    syncing=null;if(again)scheduleSync()
  })
  return syncing
}
function pairView(){
  const linked=!!code()
  field.value=code()?.match(/.{4}/g).join('-')||'';field.readOnly=linked
  $('#createCloud').hidden=$('#join').hidden=linked
  $('#copyCode').hidden=$('#refresh').hidden=!linked
  $('#pairNote').textContent=linked?'Введи этот секретный код на втором устройстве. Не публикуй его. После подключения изменения передаются автоматически.':'На первом устройстве создай код. На втором введи его ниже. Зашифрованные проекты и импортированные аудиофайлы будут переданы в облако и объединены с проектами второго устройства.'
}
$('#sync').onclick=()=>{pairView();pair.showModal()}
$('#pairClose').onclick=()=>pair.close()
async function link(secret,mode){
  if(!/^[0-9a-f]{32}$/.test(secret))return state('Нужны 32 символа кода')
  $('#join').disabled=$('#createCloud').disabled=true
  await sync(secret,mode)
  $('#join').disabled=$('#createCloud').disabled=false
  if(code())pairView()
}
$('#createCloud').onclick=()=>link(hex(random(16)),'create')
$('#join').onclick=()=>link(field.value.toLowerCase().replace(/[-\s]/g,''),'join')
$('#refresh').onclick=()=>sync()
$('#copyCode').onclick=async()=>{
  field.select()
  try{await navigator.clipboard.writeText(field.value);$('#syncStatus').textContent='Код скопирован'}catch{document.execCommand('copy')}
}
async function boot(){
  await list()
  if(code()){ $('#sync').textContent='⇄ Устройства';sync() }
  setInterval(()=>{if(!document.hidden&&!project&&!login.open&&!syncing&&code())sync()},30000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!project)sync()})
  window.addEventListener('online',()=>sync())
  if(!desktop&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{})
}

