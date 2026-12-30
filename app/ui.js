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
 if(page==='library')return drawLibrary()
 button(nav,'Search',showSearch).setAttribute('aria-current',!['queue','job'].includes(page))
 button(nav,'Downloads',showQueue).setAttribute('aria-current',['queue','job'].includes(page))
 if(settingsAvailable){button(nav,'Organize',()=>openLibrary());button(nav,'Settings',settings)}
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
