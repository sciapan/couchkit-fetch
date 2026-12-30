// Library has its own desktop IPC route, independent of service credentials.
let libraryResume, libraryConfig, inventory, wizard, libraryBack, libraryNext
const methods=['Hardlink','Copy','Move']
const methodHelp={
 Hardlink:'Keep seeding without using extra space for a copy. Both names share the same file and must be on the same filesystem.',
 Copy:'Keep the original and save a separate copy in the library. This uses extra space and works across drives.',
 Move:'Copy and verify the batch before removing originals. This needs temporary space and stops seeding.'
}
const basename=path=>path.split('/').pop()

async function libraryCall(action,data={}){
 const value=await desktop.send({op:'library',action,...data})
 if(value.error)throw Error(value.error)
 return value
}

function openLibrary(configure=false,sourceIndex=0){
 return run('Opening library…',async()=>{
  libraryConfig=await libraryCall('settings')
  inventory=null
  if(configure||!libraryConfig.id){
   const status=libraryConfig.id?await libraryCall('kodiPreview').catch(error=>({error:error.message})):null
   return librarySettings(status,sourceIndex)
  }
  await scanLibrary()
 })
}
async function scanLibrary(notice=''){
 try{
  inventory=await libraryCall('scan')
  render('library',undefined,inventory.recovery||notice)
 }catch(error){
  inventory=null
  render('library',undefined,error.message)
 }
}

function libraryHints(){
 const controls=['✚ Move','A Select','B Back']
 if(libraryNext)controls.push('Y '+libraryNext.label)
 if(nav.children.length)controls.push('LB Downloads')
 controls.push('Start Exit')
 renderHints(controls)
}

function libraryAction(key){
 const current=document.activeElement
 if(fieldEditor)return setupAction(key,current)
 if(key==='Escape')return libraryBack()
 if(key==='Menu'){
  const saved=[...main.childNodes], tabs=[...nav.childNodes], status=msg.textContent
  libraryResume=()=>{
   page=body.dataset.page='library'
   main.replaceChildren(...saved)
   nav.replaceChildren(...tabs)
   msg.textContent=status
   hints()
   current.focus()
  }
  return openExit()
 }
 if(key==='Y')return libraryNext?.action()
 if(key==='LB'&&nav.children.length)return showQueue()
 if(key==='Enter')return current.tagName==='INPUT'?editField(current):current.click()
 const controls=[...document.querySelectorAll('button,input')]
 const index=controls.indexOf(current)
 if(nav.contains(current)){
  if(key==='ArrowDown')controls[nav.children.length]?.focus()
  if(key==='ArrowRight')current.nextElementSibling?.focus()
  if(key==='ArrowLeft')current.previousElementSibling?.focus()
 }else if(key==='ArrowUp'&&index===nav.children.length&&nav.children.length)nav.children[2].focus()
 else if(key==='ArrowUp'||key==='ArrowDown')controls[index+(key==='ArrowUp'?-1:1)]?.focus()
}

function heading(text){
 const el=document.createElement('h2')
 el.textContent=text
 main.append(el)
}
function field(label,object,key,onchange=()=>{}){
 const line=document.createElement('label')
 line.textContent=label
 const input=document.createElement('input')
 input.value=object[key]
 input.spellcheck=false
 input.oninput=()=>{
  if(fieldEditor){fieldEditor.changed=true;return}
  object[key]=input.value
  onchange()
 }
 line.append(input)
 main.append(line)
 return input
}
function libraryScreen(title,back,next=null){
 generation++
 page=body.dataset.page='library'
 main.replaceChildren()
 nav.replaceChildren()
 msg.textContent=title
 libraryBack=back
 libraryNext=next
 hints()
 main.scrollTop=0
}
function primary(label,action){
 const el=button(main,label,action)
 el.className='primary'
 return el
}
function returnFromLibrary(){
 if(token)return showSearch()
 return settings()
}
let librarySelection=null
function drawLibrary(){
 const notice=msg.textContent
 libraryScreen(notice||libraryConfig.root,returnFromLibrary,{label:'Refresh',action:()=>openLibrary()})
 if(token){
  button(nav,'Search',showSearch)
  button(nav,'Downloads',showQueue)
  button(nav,'Library',()=>openLibrary()).setAttribute('aria-current','true')
  button(nav,'Settings',settings)
  hints()
 }
 const rows=[]
 function rememberRow(el,key){
  const index=rows.length
  rows.push({key,el})
  el.onfocus=()=>{librarySelection={key,index,root:libraryConfig.id}}
  el.addEventListener('click',el.onfocus,{capture:true})
 }
 if(inventory){
  heading('Unorganized · '+inventory.groups.length)
  for(const warning of inventory.warnings)details(main,[warning])
  for(const missing of inventory.missing){
   const edit=row('Edit source '+(missing.index+1),'Offline or missing',()=>openLibrary(true,missing.index))
   details(edit,[missing.path])
  }
  if(inventory.missing.length||inventory.warnings.length){
   details(main,['Scan incomplete. Check the folder path or reconnect your drive.'])
   button(main,'Retry scan',()=>openLibrary())
  }else if(!inventory.groups.length)details(main,['No videos waiting to be organized.'])
  for(const group of inventory.groups){
   const count=group.files.length
   const info=count<group.total?count+' of '+group.total+' remaining':count===1?'1 video':count+' videos'
   const el=row(basename(group.path),info+' · '+size(group.files.reduce((n,f)=>n+f.size,0)),()=>beginGroup(group))
   details(el,[group.path])
   rememberRow(el,group.path)
  }
  const shows=new Map(), movies=[]
  for(const path of inventory.organized){
   const parts=path.split('/')
   if(parts[0]!=='TV Shows'||parts.length<4){movies.push(path);continue}
   if(!shows.has(parts[1]))shows.set(parts[1],new Map())
   const seasons=shows.get(parts[1])
   if(!seasons.has(parts[2]))seasons.set(parts[2],[])
   seasons.get(parts[2]).push(path)
  }
  heading('Organized · '+(movies.length+shows.size))
  if(!inventory.organized.length)details(main,['No videos in this library yet.'])
  for(const [name,seasons] of shows){
   const show=()=>{
    libraryScreen(name,()=>render('library'))
    for(const [season,files] of seasons)row(season,files.length+' videos',()=>{
     libraryScreen(name+' · '+season,show)
     for(const file of files)row(basename(file),'',()=>{msg.textContent=file})
     focusAt(0)
    })
    focusAt(0)
   }
   rememberRow(row(name,seasons.size===1?'1 season':seasons.size+' seasons',show),'show/'+name)
  }
  for(const file of movies)rememberRow(row(basename(file),file.startsWith('Movies/')?'Movie':'Video',()=>{msg.textContent=file}),file)
 }
 button(main,'Library settings',()=>openLibrary(true))
 button(main,'Refresh',()=>openLibrary())
 if(rows.length){
  const prior=librarySelection?.root===libraryConfig.id?librarySelection:null
  const target=rows.find(r=>r.key===prior?.key)??rows[Math.min(prior?.index??0,rows.length-1)]
  target.el.focus({preventScroll:true})
  target.el.scrollIntoView({block:'nearest'})
 }else focusAt(nav.children.length)
}
