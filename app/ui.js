const $=s=>document.querySelector(s), main=$('main'), nav=$('nav'), msg=$('#status')
const desktop=window.couchkitFetch
const body=document.body
body.classList.toggle('large',localStorage.getItem('largeText')==='true')
function toggleText(){
 const large=body.classList.toggle('large')
 localStorage.setItem('largeText',String(large))
 hints()
 document.activeElement?.scrollIntoView({block:'nearest'})
}
let token=desktop?'':document.body.dataset.token
let page='search', query='', ru=false, results=[], jobs=[], selection=0, busy=false, keyIndex=0
const samples=['Big Buck Bunny','Sintel','Tears of Steel','Elephants Dream'].map((title,i)=>({title,size:(i+1)*840000000,seeders:45-i*9,indexer:'Sample',guid:title}))
let editing=false, pendingRead=null, receipt=''
let draft='', sort=0, activeResult='', activeJob='', refreshing=false, generation=0
const sorts=['Most seeds','Smallest first','Largest first']
const resultKey=r=>JSON.stringify([r.indexerId,r.guid])
if(!token&&!desktop)results=samples.slice()
let demo=[{name:'Sintel',hashString:'Sintel',percentDone:.42,status:4,totalSize:1680000000,rateDownload:2300000}]
async function request(op,data={},signal){
 if(!token)return sendRequest(op,data,signal)
 const name=['search','grab'].includes(op)?'prowlarr':'transmission'
 const state=health[name]
 let error=''
 try{return await sendRequest(op,data,signal)}
 catch(e){error=e.message;throw e}
 finally{
  if(!signal?.aborted&&state===health[name]){
   recordResult(name,op,error)
  }
 }
}
async function sendRequest(op,data={},signal){
 if(desktop&&token){
  const value=await desktop.send({op,...data})
  if(value?.error)throw Error(value.error)
  return value
 }
 if(token){
  const res=await fetch('/api',{signal,method:'POST',headers:{'Content-Type':'application/json','X-TV':token},body:JSON.stringify({op,...data})})
  const value=await res.json()
  if(!res.ok)throw Error(value)
  return value
 }
 if(op==='search')return samples.filter(s=>s.title.toLowerCase().includes(data.query.toLowerCase()))
 if(op==='queue')return demo.map(j=>({...j}))
 if(op==='grab'){
  const item=samples.find(s=>s.guid===data.guid)
  if(!demo.some(j=>j.name===item.title))demo.push({name:item.title,hashString:item.guid,percentDone:0,status:4,totalSize:item.size,rateDownload:3200000})
 }else demo.find(j=>j.hashString===data.id).status=op==='start'?4:0
}
function button(parent,text,action){
 const el=document.createElement('button')
 el.textContent=text; el.onclick=()=>{if(!busy)action()};parent.append(el);return el
}
function row(name,info,action){
 const el=button(main,'',action)
 const line=document.createElement('div');line.className='row'
 for(const [tag,text] of [['span',name],['small',info]]){
  const x=document.createElement(tag);x.textContent=text;line.append(x)
 }
 el.append(line);return el
}
function size(n){
 if(n==null)return 'Unknown size'
 if(n>=1e9)return (n/1e9).toFixed(2)+' GB'
 if(n>=1e6)return (n/1e6).toFixed(1)+' MB'
 return Math.round(n/1000)+' KB'
}
function eta(seconds){
 if(!Number.isFinite(seconds)||seconds<0)return ''
 const minutes=Math.ceil(seconds/60)
 return minutes>=60?Math.floor(minutes/60)+'h '+minutes%60+'m left':Math.max(1,minutes)+'m left'
}
function details(el,values){
 const info=document.createElement('div')
 info.className='details'
 info.textContent=values.filter(Boolean).join('   ·   ')
 el.append(info)
}
const focusAt=i=>{
 const a=document.querySelectorAll('button')
 const el=a[Math.min(a.length-1,Math.max(0,i))]
 el?.focus({preventScroll:true})
 el?.scrollIntoView({block:'nearest'})
}
function remember(el,key){
 el.onfocus=()=>{if(page==='search')activeResult=key;else activeJob=key}
}
function hints(){
 const actions=page==='keys'?['X Delete','Y Search']:page==='search'&&results.length?['Y Sort']:page==='queue'?['Y Refresh']:[]
 if(page==='search')actions.push(body.classList.contains('large')?'X Standard text':'X Larger text')
 $('footer').replaceChildren()
 const controls=page==='choose'
  ?fieldEditor?['✚ Move','A Type','X Delete','Y Done','B Cancel']:['✚ Move','A Select','B Back','X Text size']
  :['✚ Move','A Select',page==='keys'?'B Cancel edits':'B Back',...actions,...(nav.children.length?['LB/RB Views']:[]),...(desktop?['Start Exit']:[])]
 for(const hint of controls){
  const [key,...label]=hint.split(' ')
  const b=document.createElement('b');b.textContent=key
  b.className=key==='✚'?'pad':key.length>1?'wide':''
  const group=document.createElement('span')
  group.append(b,label.join(' '))
  $('footer').append(group)
 }
 if(page==='choose'&&!fieldEditor)$('footer').append('Type or paste directly into a field')
}
// Only read operations can be abandoned. A cancelled reply must never
// overwrite a newer request, even if the service already finished it.
async function read(label,fetchData,apply){
 if(busy)return
 const controller=new AbortController()
 pendingRead=controller
 busy=true
 msg.textContent=label
 try{
  const value=await fetchData(controller.signal)
  if(controller.signal.aborted)return
  // Once we start applying a checked result, there is no pending read to cancel.
  pendingRead=null
  await apply(value)
 }catch(e){
  if(!controller.signal.aborted)msg.textContent=e.message
 }finally{
  if(!controller.signal.aborted){pendingRead=null;busy=false}
 }
}
function cancelRead(){
 pendingRead.abort()
 pendingRead=null
 busy=false
 if(desktop&&(token||page==='choose'))desktop.send({op:'cancel'})
 if(page==='keys')showDraft()
 else {$('#connection').inert=false;msg.textContent='Connection check cancelled.'}
}
async function run(label,fn){
 if(busy)return
 busy=true;msg.textContent=label
 try{await fn()}catch(e){msg.textContent=e.message}finally{busy=false}
}
function search(){
 const term=draft.trim()
 if(!term){msg.textContent='Enter a title first';return}
 read('Searching…  B Cancel',async signal=>{
  if(refreshing)await refreshing.catch(()=>{})
  if(!signal.aborted)return request('search',{query:term},signal)
 },rows=>{
  editing=false
  results=rows
  query=term;activeResult='';keyIndex=0
  render('search',nav.children.length+(results.length?1:0))
 })
}
function showSearch(){
 if(editing)render('keys',nav.children.length+keyIndex)
 else render('search')
}
function showQueue(){
 render('queue')
 refresh()
}
function refreshError(error){
 return receipt?'Couldn’t refresh Downloads. Press Y to retry. '+receipt:error.message
}
async function refresh(){
 if(page!=='queue'||busy||refreshing)return
 refreshing=request('queue')
 const ticket=generation
 try{
  const hadJobs=jobs.length>0
  const updated=await refreshing
  if(page==='queue'&&ticket===generation&&!busy){
   jobs=updated
   const focused=document.activeElement
   const navIndex=[...nav.children].indexOf(focused)
   const bottom=focused===main.lastElementChild
   render('queue',navIndex>=0?navIndex:bottom&&hadJobs&&jobs.length&&focused?.dataset.refresh?jobs.length+nav.children.length:undefined)
  }
 }catch(e){if(ticket===generation&&!busy)msg.textContent=refreshError(e)}
 finally{refreshing=false}
}
setInterval(()=>{
 if(!token)for(const j of demo){
  if(j.status!==4)continue
  j.percentDone=Math.min(1,j.percentDone+3*j.rateDownload/j.totalSize)
  if(j.percentDone===1)j.status=6
 }
 if(!document.hidden)refresh()
},3000)
async function sendRelease(item) {
  await run('Sending…', async () => {
    if (refreshing) await refreshing.catch(() => {})
    await request('grab', {guid:item.guid, indexerId:item.indexerId})
    // Prowlarr acknowledges the request without a Transmission hash.
    activeJob = ''
    receipt = 'Sent “' + item.title + '” to ' + (token ? 'Prowlarr.' : 'demo Downloads.')
    render('queue', 1, receipt)
  })
  if (page === 'queue') refresh()
}

function changeTransfer(item) {
  return run('Checking transfer…', async () => {
    // A poll that started before confirmation may itself be stale.
    if (refreshing) await refreshing.catch(() => {})
    const latest = await request('queue')
    const current = latest.find(job => job.hashString === item.hashString)
    if (!current || Boolean(current.status) !== Boolean(item.status)) {
      jobs = latest
      render('queue', 1, 'Transfer changed. Check Downloads before trying again.')
      return
    }
    msg.textContent = item.status ? 'Pausing…' : 'Resuming…'
    await request(item.status ? 'stop' : 'start', {id:item.hashString})
    activeJob = item.hashString
    render('queue', 1, 'Updating…')
    try {
      jobs = await request('queue')
      render('queue', undefined, 'Updated.')
    } catch {
      msg.textContent = 'Transfer updated. Couldn’t refresh Downloads. Press Y to retry.'
    }
  })
}

function render(next,index,notice=''){
 const oldPage=page,scroll=main.scrollTop
 if(oldPage==='keys'&&editing&&next!=='keys'){
  const focusedKey=[...main.querySelectorAll('#keys button')].indexOf(document.activeElement)
  if(focusedKey>=0)keyIndex=focusedKey
 }
 generation++
 body.dataset.page=next
 page=next;nav.replaceChildren();main.replaceChildren();msg.textContent=notice
 if(page!=='queue')receipt=''
 if(page==='choose'||page==='exit'){
  const h=document.createElement('h2')
  h.textContent=page==='choose'?(formReturn?'Connection settings':'Welcome to CouchKit Fetch'):'Exit CouchKit Fetch?'
  main.append(h)
  hints()
  if(page==='choose')return
  button(main,'Keep browsing',closeExit)
  button(main,'Exit CouchKit Fetch',()=>desktop.send({op:'exit'}))
  focusAt(0);return
 }
 button(nav,'Search',showSearch).setAttribute('aria-current',!['queue','job'].includes(page))
 button(nav,'Downloads',showQueue).setAttribute('aria-current',['queue','job'].includes(page))
 if(settingsAvailable)button(nav,'Settings',settings)
 hints()
 if(page==='search'){
  const input=button(main,query||'Search for a title…',()=>{editing=true;draft=query;render('keys',nav.children.length+keyIndex)})
  input.className='query'
  remember(input,'')
  if(!query&&!results.length){
   const art=document.createElement('div')
   art.className='empty-search'
   art.setAttribute('aria-hidden','true')
   main.append(art)
  }
  msg.textContent=results.length?results.length+(results.length===1?' result':' results')+'   ·   '+sorts[sort]:query?'No matches. Try another title.':token?'Search your enabled Prowlarr indexers.':'Try “Sintel” or “Big Buck Bunny”.'
  results.sort((a,b)=>sort===0?(b.seeders||0)-(a.seeders||0):sort===1?a.size-b.size:b.size-a.size)
  results.forEach((r,i)=>{
   const el=row(r.title,(r.seeders??'–')+' seeds',()=>{selection=i;render('grab')})
   details(el,[r.indexer,size(r.size)])
   remember(el,resultKey(r))
  })
  index??=results.findIndex(r=>resultKey(r)===activeResult)+1+nav.children.length
 }else if(page==='keys'){
  showDraft()
  keyboard()
 }else if(page==='queue'){
  msg.textContent=notice||receipt||(jobs.length?jobs.length+(jobs.length===1?' transfer':' transfers')+'   ·   '+jobs.filter(j=>j.status===4).length+' downloading   ·   Updates every 3s':'Checking downloads…')
  if(!jobs.length&&!notice&&!receipt&&oldPage==='queue')msg.textContent='No downloads yet.'
  jobs.forEach((j,i)=>{
   const state=['Paused','Waiting','Checking','Queued','Downloading','Seed queue','Seeding'][j.status]
   const percent=j.percentDone>=1?'100%':Math.floor(j.percentDone*100)+'%'
   const el=row(j.name,percent,()=>{selection=i;render('job')})
   const bar=document.createElement('progress');bar.max=1;bar.value=j.percentDone;el.append(bar)
   const info=[state,size(j.totalSize*j.percentDone)+' / '+size(j.totalSize)]
   if(j.status===4)info.push(size(j.rateDownload)+'/s',eta(j.eta??((1-j.percentDone)*j.totalSize/j.rateDownload)))
   details(el,[...info,j.errorString])
   remember(el,j.hashString)
  })
  const reload=button(main,'Refresh',refresh);reload.dataset.refresh='yes'
  const match=jobs.findIndex(j=>j.hashString===activeJob)
  index??=match>=0?match+nav.children.length:activeJob||receipt?1:nav.children.length
 }else{
  const grab=page==='grab',item=(grab?results:jobs)[selection]
  const title=document.createElement('h2');title.tabIndex=-1;title.textContent=item.title||item.name;main.append(title)
  msg.textContent=grab?[item.indexer,size(item.size)].filter(Boolean).join(' · '):item.errorString||size(item.totalSize)
  button(main,'Cancel',back)
  if(grab)button(main,'Send to Transmission',()=>sendRelease(item))
  else button(main,item.status?'Pause':'Resume',()=>changeTransfer(item))
 }
 main.scrollTop=oldPage===next?scroll:0
 focusAt(index??nav.children.length)
}
let preferredX=null
function keyboard(parent=main,layout=0){
 const grid=document.createElement('div')
 grid.id='keys'
 parent.append(grid)
 preferredX=null
 const symbols=['!@#$%^&*()_+', '~`|{}[]<>?=', String.raw`'"\;,:/.-`,'€£¥']
 const latin=['1234567890-.','qwertyuiop','asdfghjkl','zxcvbnm:/_']
 const rows=fieldEditor?[latin,latin.map(r=>r.toUpperCase()),symbols][layout]:ru?['ё1234567890-.','йцукенгшщзхъ','фывапролджэ','ячсмитьбю']:
               ['1234567890-.','qwertyuiop','asdfghjkl','zxcvbnm']
 grid.style.setProperty('--columns',rows[0].length)
 for(const letters of rows){
  const line=document.createElement('div')
  grid.append(line)
  for(const c of letters)button(line,c,()=>type(c))
 }
 const controls=document.createElement('div')
 controls.className='controls'
 grid.append(controls)
 if(fieldEditor)button(controls,['ABC','#+=','abc'][layout],()=>{
  grid.remove()
  keyboard(parent,(layout+1)%3)
  $('.controls button').focus()
 })
 else button(controls,ru?'ABC':'АБВ',()=>{
  ru=!ru
  keyIndex=0
  render('keys')
  $('.controls button').focus()
 })
 button(controls,'Clear',()=>{if(fieldEditor)fieldEditor.input.value='';else draft='';type('')})
 button(controls,'Space',()=>type(' ')).className='space'
 button(controls,'⌫',()=>type('Backspace'))
 if(fieldEditor)button(controls,'Done',()=>fieldEditor.finish(true))
 else button(controls,'Search',search)
 grid.addEventListener('focusin',e=>{
  if(!fieldEditor)keyIndex=[...grid.querySelectorAll('button')].indexOf(e.target)
  preferredX=null
 })
}
function moveKey(current,dx,dy){
 if(dx){
  const target=dx<0?current.previousElementSibling:current.nextElementSibling
  target?.focus()
  return
 }
 const row=current.parentElement
 const adjacent=dy<0?row.previousElementSibling:row.nextElementSibling
 if(!adjacent){
  if(dy<0&&!fieldEditor)focusAt(0)
  return
 }
 // Preserve the column across staggered rows and wide controls.
 const rect=current.getBoundingClientRect()
 const x=preferredX??(rect.left+rect.width/2)
 function distance(el){
  const box=el.getBoundingClientRect()
  return Math.max(0,box.left-x,x-box.right)
 }
 const target=[...adjacent.children].reduce((a,b)=>distance(a)<=distance(b)?a:b)
 target.focus()
 preferredX=x
}
function showDraft(){
 msg.textContent=draft+'▏'
 msg.scrollTop=msg.scrollHeight
}
function type(c){
 if(fieldEditor){
  fieldEditor.changed=true
  const input=fieldEditor.input
  input.value=c==='Backspace'?input.value.slice(0,-1):input.value+c
  input.scrollLeft=input.scrollWidth
  return
 }
 draft=c==='Backspace'?draft.slice(0,-1):(draft+c).slice(0,160)
 showDraft()
}
let exitOrigin
function openExit(){
 exitOrigin=[page,[...document.querySelectorAll('button')].indexOf(document.activeElement)]
 render('exit')
}
function closeExit(){
 render(...exitOrigin)
 if(page==='queue')refresh()
}
function back(){
 if(page==='exit')return closeExit()
 if(desktop&&page==='search')return openExit()
 if(page==='keys'){editing=false;draft=query}
 if(page==='queue')return showSearch()
 if(page==='job')render('queue',selection+nav.children.length)
 else if(page==='grab')render('search',selection+1+nav.children.length)
 else render('search')
}
function act(k){
 if(busy){
  if(k==='Escape'&&pendingRead)cancelRead()
  return
 }
 if(page==='choose')return setupAction(k,document.activeElement)
 if(desktop&&k==='Menu'&&page!=='choose'&&page!=='exit')return openExit()
 const current=document.activeElement,i=[...document.querySelectorAll('button')].indexOf(current)
 if(k==='Escape')return back()
 if((page==='choose'||page==='exit')&&(k==='LB'||k==='RB'))return
 if(k==='LB')return showSearch()
 if(k==='RB')return showQueue()
 if(k==='X'&&(page==='search'||page==='choose'))return toggleText()
 if(k==='X'&&page==='keys')return type('Backspace')
 if(k==='Y'){
  if(page==='keys')return search()
  if(page==='queue')return refresh()
  if(page==='search'&&results.length){sort=(sort+1)%sorts.length;render('search',i<=nav.children.length?i:undefined)}
  return
 }
 if(k==='X')return
 if(k==='Enter')return current.closest('button')?.click()
 if(!k.startsWith('Arrow'))return
 const dx=k==='ArrowLeft'?-1:k==='ArrowRight'?1:0
 const dy=k==='ArrowUp'?-1:k==='ArrowDown'?1:0
 if(page==='keys'){
  if(i>=nav.children.length)return moveKey(current,dx,dy)
  if(dy>0)return focusAt(nav.children.length+keyIndex)
 }
 if(nav.contains(current)){
  if(dx)focusAt(Math.max(0,Math.min(nav.children.length-1,i+dx)))
  if(dy>0)focusAt(nav.children.length)
  return
 }
 if(!dy)return
 if(current===main.querySelector('h2')){
  if(dy<0&&main.scrollTop===0)return focusAt(page==='job'?1:0)
  if(dy>0&&current.getBoundingClientRect().bottom<=main.getBoundingClientRect().bottom)return focusAt(nav.children.length)
  main.scrollBy(0,dy*main.clientHeight*.75)
  return
 }
 if(i===nav.children.length&&dy<0&&nav.children.length){
  if(main.scrollTop>0&&(page==='grab'||page==='job')){
   main.querySelector('h2').focus({preventScroll:true})
   main.scrollBy(0,-main.clientHeight*.75)
   return
  }
  return focusAt(page==='queue'||page==='job'?1:0)
 }
 focusAt(i+dy)
}
window.onkeydown=e=>{
 if(busy){
  if(e.key==='Escape'&&!e.repeat)act('Escape')
  e.preventDefault()
  return
 }
 if(page==='choose'){
  if(e.target.tagName==='INPUT'&&['ArrowLeft','ArrowRight'].includes(e.key))return
  if(fieldEditor&&e.target.tagName!=='INPUT'&&!e.ctrlKey&&!e.metaKey&&(e.key.length===1||e.key==='Backspace')){
   e.preventDefault();return type(e.key)
  }
 }
 if(e.ctrlKey||e.altKey||e.metaKey)return
 if(page==='keys'&&e.key==='Enter'&&e.shiftKey){e.preventDefault();return search()}
 if(e.key==='F3'&&!e.repeat){e.preventDefault();toggleText();return}
 if(e.key==='F2'){e.preventDefault();return act('Y')}
 if(page==='keys'&&(e.key.length===1||e.key==='Backspace')){e.preventDefault();type(e.key);return}
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','Escape'].includes(e.key)){
  e.preventDefault();if(!e.repeat||e.key.startsWith('Arrow'))act(e.key)
 }
}
let held='',repeat=0
function poll(t){
 const pad=[...(navigator.getGamepads?.()||[])].find(Boolean)
 const map={2:'X',3:'Y',9:'Menu',0:'Enter',1:'Escape',4:'LB',5:'RB',12:'ArrowUp',13:'ArrowDown',14:'ArrowLeft',15:'ArrowRight'}
 let k=''
 if(pad&&document.hasFocus()){
  k=map[Object.keys(map).find(i=>pad.buttons[i]?.pressed)]||''
  const [x,y]=pad.axes
  if(!k)k=y<-.6?'ArrowUp':y>.6?'ArrowDown':x<-.6?'ArrowLeft':x>.6?'ArrowRight':''
 }
 if(k&&(k!==held||(k.startsWith('Arrow')&&t>repeat))){act(k);repeat=t+(k===held?150:420)}
 held=k;requestAnimationFrame(poll)
}
function start(mode,connected=false){
 clearTimeout(confirmationTimer)
 token=mode==='live'?'ipc':''
 results=mode==='demo'?samples.slice():[]
 if(mode==='choose'){
  $('#mode').textContent='SETUP'
  return settings()
 }
 showMode(connected)
 jobs=[];query=draft=activeJob=activeResult='';editing=false;keyIndex=0
 render('search')
}
trackConnections()
if(desktop){
 desktop.send({op:'mode'}).then(mode=>{settingsAvailable=mode!=='demo';start(mode)})
}else {showMode();render('search')}
requestAnimationFrame(poll)
