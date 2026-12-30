function kodiReady(plan){
 return plan.access!=='hidden'&&plan.folders.every(f=>f.registered&&f.created)
}

function kodiScreen(plan,back){
 libraryScreen('Set up Kodi · Main profile',back)
 heading('Library access')
 details(main,[plan.root])
 details(main,[plan.access==='hidden'?'Grant the Kodi Flatpak read-only access to this folder for your account.':
  'Kodi already has '+plan.access+' access. Fetch will keep this permission.'])
 heading('Video sources')
 for(const item of plan.folders){
  const changes=[]
  if(!item.created)changes.push('Create folder')
  changes.push(item.registered?'Already registered':'Add video source')
  details(main,[item.folder,...changes])
 }
 if(!kodiReady(plan)){
  details(main,['Keep Kodi closed. Fetch backs up existing sources.xml before editing it.'])
 }
 details(main,['In Kodi, open Videos → Files and set the content type for each source. This step does not start a library scan.'])
 button(main,'Back to settings',back).focus()
 if(!kodiReady(plan))primary('Confirm Kodi setup',()=>run('Setting up Kodi…',async()=>{
  const result=await libraryCall('kodiSetup',{plan})
  back(result)
  msg.textContent='Kodi is ready. Open Videos → Files in Kodi to set content types.'
 }))
}

function undoKodiScreen(plan,back){
 libraryScreen('Undo Kodi setup · Main profile',back)
 heading('Video sources')
 details(main,[plan.root])
 for(const name of plan.remove)details(main,['Remove',name])
 for(const name of plan.keep)details(main,['Skip changed, missing or ambiguous source',name])
 if(!plan.remove.length&&!plan.keep.length)details(main,['No sources recorded for this library on this device. Earlier versions did not track setup changes.'])
 heading('Library access')
 details(main,[plan.revoke?'Remove the read-only permission Fetch added for this folder.':
  plan.tracked?'Permission retained because a source or permission changed.':'No recorded permission to remove.'])
 details(main,['Keep Kodi closed. Media, folders, other sources and the Kodi database stay in place. Fetch backs up sources.xml before editing it.'])
 button(main,'Back to settings',back).focus()
 if(plan.remove.length||plan.revoke)primary('Confirm Undo',()=>run('Undoing Kodi setup…',async()=>{
  const result=await libraryCall('kodiUndo',{plan})
  back(result)
  msg.textContent='Removed the selected Kodi setup changes. Media files are unchanged.'
 }))
}
