function librarySettings(kodiStatus,sourceIndex){
 const draft=structuredClone(libraryConfig)
 const cancel=()=>libraryConfig.id?openLibrary():returnFromLibrary()
 async function persist(){
  libraryConfig=await libraryCall('save',{settings:draft})
 }
 function save(){
  run('Saving library…',async()=>{
   await persist()
   await scanLibrary()
  })
 }
 function display(index=0){
  libraryScreen('Library settings',cancel,{label:'Save',action:save})
  details(main,['Fetch organizes movies, TV shows and music into folders Kodi can recognize. You review each import before Fetch changes any files.'])
  heading('Source directories')
  details(main,['Choose which folders Fetch scans for videos and music. Files found in these folders and their subfolders appear in Organize until you import them.'])
  details(main,['Select Preferred method to change the default for each folder. You can choose a different method at import time.'])
  draft.sources.forEach((source,i)=>{
   field('Source '+(i+1),source,'path')
   const method=row('Preferred method',source.method,()=>{
    source.method=methods[(methods.indexOf(source.method)+1)%methods.length]
    method.querySelector('small').textContent=source.method
    method.querySelector('.details').textContent=methodHelp[source.method]
    method.scrollIntoView({block:'nearest'})
   })
   details(method,[methodHelp[source.method]])
   method.querySelector('.details').setAttribute('aria-live','polite')
   button(main,'Remove source '+(i+1),()=>{draft.sources.splice(i,1);display(i*3)})
  })
  button(main,'+ Add directory',()=>{
   draft.sources.push({path:'~/',method:'Copy'})
   display((draft.sources.length-1)*3)
  })
  heading('Library destination')
  details(main,['Choose where Fetch stores organized media. Kodi can use Movies, TV Shows and Music as separate sources.'])
  field('Library root',draft,'root',()=>updateKodiStatus())
  details(main,['Fetch keeps your import history in .couchkit.db in this folder. Make sure the drive is connected and writable.'])
  heading('Kodi integration')
  const kodiIndex=main.querySelectorAll('button,input').length
  const needsSave=()=>!libraryConfig.id||draft.root!==libraryConfig.root
  const setup=row('Set up Kodi','',()=>{
   run(needsSave()?'Saving library…':'Checking Kodi…',async()=>{
    if(needsSave()){
     await persist()
     kodiStatus={error:'Check Kodi setup again.'}
     display(kodiIndex)
    }
    try{
     const plan=await libraryCall('kodiPreview')
     kodiStatus=plan
     kodiScreen(plan,result=>{
      if(result)kodiStatus=result
      display(kodiIndex)
     })
    }catch(error){
     kodiStatus={error:error.message}
     display(kodiIndex)
     msg.textContent=error.message
    }
   })
  })
  details(setup,[''])
  function updateKodiStatus(){
   setup.querySelector('span').textContent=needsSave()?'Save and review Kodi setup':'Set up Kodi'
   const hint=needsSave()?'Save library settings now. Review and confirm Kodi changes separately.':
    kodiStatus.error||(kodiReady(kodiStatus)?'Kodi has library access and all three media sources.':
    'Review library access and register Movies, TV Shows and Music in Kodi. Close Kodi before setup.')
   setup.querySelector('.details').textContent=hint
  }
  updateKodiStatus()
  const undo=button(main,'Undo Kodi setup',()=>{
   if(needsSave()){
    msg.textContent='Save the destination before undoing Kodi setup.'
    return
   }
   run('Checking recorded Kodi changes…',async()=>{
    const plan=await libraryCall('kodiUndoPreview')
    undoKodiScreen(plan,result=>{
     if(result)kodiStatus=result
     display(kodiIndex+1)
    })
   })
  })
  details(undo,['Review sources and access added by Fetch for this library.'])
  primary('Save library settings',save)
  button(main,'Cancel',cancel)
  main.querySelectorAll('button,input')[index]?.focus()
 }
 display(sourceIndex*3)
}
