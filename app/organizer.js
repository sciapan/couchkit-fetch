function beginGroup(group,music){
 const mixed=group.albums?.length&&group.files.length
 if(mixed&&music===undefined)return chooseMedia(group)
 if(music||!group.files.length){
  const albums=group.albums.map(a=>({...a,selected:true}))
  wizard={group,albums,files:albums.flatMap(a=>a.files),mixed,
          method:!group.linkable&&group.method==='Hardlink'?'Copy':group.method}
  return chooseMethod()
 }
 const files=structuredClone(group.files)
 const first=files.find(f=>f.episode)
 wizard={group,files,mixed,tv:!!first,show:{title:first?.title||basename(group.path),year:first?.year||''},
         method:!group.linkable&&group.method==='Hardlink'?'Copy':group.method}
 chooseMethod()
}
function chooseMethod(){
 const w=wizard
 libraryScreen('1 / 3   ·   Choose a method',()=>w.mixed?chooseMedia(w.group):render('library'))
 heading(basename(w.group.path))
 const hints=[
  w.group.linkable?'Keep seeding without duplicating data. Both names share all edits.':'Unavailable across filesystems. Choose Copy instead.',
  'Keep the original and create an independent copy. Up to '+size(w.files.reduce((n,f)=>n+f.size,0))+' extra.',
  'Verify a separate copy before removing originals. Requires temporary space for all selected files. Stops seeding.'
 ]
 methods.forEach((method,i)=>{
  const disabled=i===0&&!w.group.linkable
  const el=row(method,disabled?'Unavailable':method===w.method?'Selected':'',()=>{
   if(!disabled){w.method=method;w.albums?chooseAlbums():metadata()}
  })
  details(el,[hints[i]])
  if(disabled)el.setAttribute('aria-disabled','true')
  if(method===w.method)el.focus()
 })
}

function titleFields(item){
 field('Title',item,'title')
 field('Year (optional)',item,'year')
}

function metadata(index=0){
 const w=wizard
 libraryScreen('2 / 3   ·   Edit metadata',chooseMethod,{label:'Review',action:review})
 const single=w.files.length===1
 const type=w.tv?'TV show':single?'Movie':'Movies'
 const next=primary('Review selected files',review)
 row('Content type',type+'  ↻',()=>{w.tv=!w.tv;metadata()})
 if(w.tv){
  titleFields(w.show)
  button(main,'Number selected episodes sequentially',()=>{
   const numbers={season:'1',episode:'1'}
   libraryScreen('Number in the order shown',()=>metadata())
   field('Season',numbers,'season').focus()
   field('First episode',numbers,'episode')
   primary('Apply numbering',()=>{
    if(!/^\d{1,3}$/.test(numbers.season)||!/^\d{1,4}$/.test(numbers.episode)){
     msg.textContent='Enter a valid season and episode.';return
    }
    let n=Number(numbers.episode)
    for(const file of w.files)if(file.selected)Object.assign(file,{season:numbers.season,episode:String(n++)})
    metadata()
   })
  })
 }
 if(single&&!w.tv){
  heading(basename(w.files[0].path))
  const file=w.files[0]
  if(file.extra){
   details(main,['Possible sample, trailer or extra. Excluded unless you choose to include it.'])
   button(main,file.selected?'Exclude file':'Include file',()=>{file.selected=!file.selected;metadata(2)})
  }
  titleFields(w.files[0])
 }else{
  heading('Files · '+w.files.filter(f=>f.selected).length+' selected')
  for(const file of w.files){
   const code=w.tv?'S'+file.season+' E'+(file.episode||'?'):[file.title,file.year].join(' ')
   const position=main.querySelectorAll('button,input').length
   const el=row((file.selected?'☑  ':'☐  ')+basename(file.path),'Edit',()=>{
    const done=()=>metadata(position)
    libraryScreen(basename(file.path),done,{label:'Done',action:done})
    if(w.tv){
     field('Season',file,'season')
     field('Episode',file,'episode')
    }else titleFields(file)
    primary('Done',done)
    main.querySelector('input').focus()
   })
   el.dataset.file=file.path
   details(el,[code,file.extra?'Possible sample, trailer or extra':''])
   button(main,file.selected?'Exclude file':'Include file',()=>{file.selected=!file.selected;metadata(position+1)})
  }
 }
 if(!single)button(main,'Review selected files',review)
 const focus=main.querySelectorAll('button,input')[index]||next
 focus.focus()
}

function review(){
 const w=wizard
 const selected=w.files.filter(f=>f.selected)
 if(!selected.length){
  msg.textContent='Select Include file for at least one video before reviewing.'
  const include=[...main.querySelectorAll('button')].find(el=>el.textContent==='Include file')
  include?.focus()
  return
 }
 if(w.tv){
  const invalid=selected.find(f=>!/^\d{1,3}$/.test(f.season)||!/^\d{1,4}$/.test(f.episode))
  if(invalid){
   msg.textContent=basename(invalid.path)+' · Enter season and episode numbers or exclude this file to organize it later as a movie.'
   const invalidRow=[...main.querySelectorAll('[data-file]')].find(el=>el.dataset.file===invalid.path)
   invalidRow?.focus()
   return
  }
 }
 const items=selected.map(f=>w.tv?{...f,...w.show}:f)
 const request={items,tv:w.tv,method:w.method}
 return previewImport(request,()=>metadata(),quantity(items.length,'video'))
}

function previewImport(request,back,label,missingTags=false,conflictingTags=false){
 return run('Checking files and destinations…',async()=>{
  const plan=await libraryCall('preview',request)
  libraryScreen('3 / 3   ·   Review   ·   '+plan.method,back)
  const extras=request.music?quantity(request.items.length,'album'):quantity(plan.files.length-request.items.length,'subtitle')
  heading(label+' · '+extras+' · '+(plan.needed?size(plan.needed):'0 B')+' extra')
  if(conflictingTags)details(main,[conflictWarning])
  if(missingTags)details(main,['Some tracks have missing tags. Kodi may group them incorrectly.'])
  if(request.music)details(main,['Audio tags stay unchanged. Original cover images are kept even when moving tracks.'])
  if(plan.gaps.length)details(main,['Check gaps in episode numbering for season '+plan.gaps.join(', ')+'.'])
  details(main,[libraryConfig.root,plan.method==='Move'?'Originals will be removed. Seeding will stop.':'Originals will be preserved.'])
  let confirm
  if(request.music)button(main,'Jump to confirmation',()=>confirm.focus())
  for(const file of plan.files){
   const el=row(basename(file.source),'',()=>{msg.textContent=file.source})
   details(el,[file.source,'→ '+file.dest])
  }
  const moving=plan.method==='Move'
  confirm=primary((moving?'Move ':'Organize ')+label,()=>importFiles(request,plan))
  if(moving)details(confirm,['Removes originals after verification. Active torrents may stop seeding.'])
  button(main,request.music?'Back to albums':'Back to metadata',back)
  focusAt(!request.music&&!moving&&plan.files.length===1?1:0)
 })
}

function importFiles(request,plan){
 return run('Organizing…',async()=>{
  const previous=[...main.childNodes]
  const current=document.activeElement
  main.replaceChildren()
  heading('Keep Fetch open and drives connected until the import finishes.')
  const counter=document.createElement('p')
  const bar=document.createElement('progress')
  bar.setAttribute('aria-label','Import progress')
  main.append(counter,bar)
  $('footer').textContent='Import in progress · Back and Exit are unavailable'
  const unsubscribe=desktop.onImportProgress(({file,index,count,done,total})=>{
   msg.textContent='File '+index+' of '+count+' · '+file
   bar.max=total||count
   bar.value=total?done:index
   counter.textContent=total?size(done)+' of '+size(total)+' copied':'Processing '+index+' of '+count
   if(total&&done===total)counter.textContent+=' · Verifying files…'
  })
  let result
  try{
   result=await libraryCall('commit',{...request,plan})
  }catch(error){
   main.replaceChildren(...previous)
   hints()
   current.focus()
   throw error
  }finally{
   unsubscribe()
  }
  await scanLibrary(result.retained.length?'Move incomplete. Check the destination. Originals kept · '+result.retained.join(', '):'Organized successfully.')
 })
}
