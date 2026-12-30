// Album edits affect the destination only. Track tags are always read-only.
const quantity=(n,label)=>n+' '+label+(n===1?'':'s')
const albumName=a=>a.album+(a.year?' ('+a.year+')':'')
const conflictWarning='Album tags differ. Kodi may show separate albums even when you keep one folder.'
const hasConflict=a=>a.splits?.length>0
const tagWarning=a=>a.files.some(f=>f.incomplete)?'Missing tags may affect how Kodi lists this album.':''

function chooseMedia(group){
 libraryScreen(basename(group.path),()=>render('library'))
 details(main,['This folder contains music and videos. The other files will stay in the list.'])
 row('Music',quantity(group.albums.length,'album'),()=>beginGroup(group,true))
 row('Videos',quantity(group.files.length,'video'),()=>beginGroup(group,false))
 focusAt(0)
}

function groupingOption(a){
 if(hasConflict(a)){
  details(main,[conflictWarning])
  const counts=a.splits.map(s=>(s.tag||'No album tag')+' · '+quantity(s.indices.length,'track'))
  details(main,counts)
  button(main,'Split by embedded tags',()=>{
   const parts=a.splits.map(s=>({
    artist:s.artist,album:s.album,year:s.year,multi:s.multi,folder:a.folder,
    files:s.indices.map(i=>a.files[i]),selected:a.selected,original:a
   }))
   wizard.albums.splice(wizard.albums.indexOf(a),1,...parts)
   chooseAlbums(parts[0])
  })
 }else if(a.original){
  button(main,'Keep as one album',()=>{
   const original=a.original
   const parts=wizard.albums.filter(part=>part.original===original)
   original.selected=parts.some(part=>part.selected)
   wizard.albums.splice(wizard.albums.indexOf(parts[0]),parts.length,original)
   chooseAlbums(original)
  })
 }
}

function chooseAlbums(focus,edit=false){
 const albums=wizard.albums
 if(albums.length===1)return editAlbum(0)
 const count=albums.filter(a=>a.selected).length
 libraryScreen('2 / 3   ·   '+count+' of '+albums.length+' albums selected',chooseMethod,
               {label:'Review',action:reviewMusic})
 let target=primary('Review selected albums',reviewMusic)
 const all=count===albums.length
 const toggle=button(main,all?'Deselect all':'Select all',()=>{
  for(const a of albums)a.selected=!all
  chooseAlbums('toggle')
 })
 if(focus==='toggle')target=toggle
 albums.forEach((a,i)=>{
  const pick=row((a.selected?'☑  ':'☐  ')+albumName(a),quantity(a.files.length,'track'),()=>{
   a.selected=!a.selected
   chooseAlbums(a)
  })
  details(pick,[a.artist,tagWarning(a)])
  const change=button(main,'Edit album and view tracks',()=>editAlbum(i))
  if(focus===a)target=edit?change:pick
  if(!a.original||a.original!==albums[i+1]?.original)groupingOption(a)
 })
 target.focus()
}

function editAlbum(i){
 const a=wizard.albums[i]
 const single=wizard.albums.length===1
 const back=single?chooseMethod:()=>chooseAlbums(a,true)
 const next=single?reviewMusic:back
 const label=single?'Review':'Done'
 libraryScreen('2 / 3   ·   Album details',back,{label,action:next})
 primary(single?'Review album':'Done',next)
 details(main,[a.folder,'Edits change folder names only. Embedded tags stay unchanged.',tagWarning(a)])
 groupingOption(a)
 field('Album artist',a,'artist')
 field('Album title',a,'album')
 field('Year (optional)',a,'year')
 heading(quantity(a.files.length,'track'))
 for(const f of a.files){
  const el=row((a.multi?'Disc '+f.disc+' · ':'')+(f.track?f.track+' · ':'')+f.title,
               f.incomplete?'Missing tags':size(f.size),()=>{msg.textContent=f.path})
  details(el,[f.performer,basename(f.path),hasConflict(a)&&(f.album?'Album tag · '+f.album:'No album tag')])
 }
 primary(single?'Review album':'Done',next)
 focusAt(0)
}

function reviewMusic(){
 const selected=wizard.albums.filter(a=>a.selected)
 if(!selected.length){msg.textContent='Select at least one album.';return}
 const items=selected.map(({artist,album,year,files})=>({
  artist,album,year,tracks:files.map(({path,stamp})=>({path,stamp}))
 }))
 const count=items.reduce((n,a)=>n+a.tracks.length,0)
 const request={items,method:wizard.method,music:true,tv:false}
 return previewImport(request,()=>chooseAlbums(),quantity(count,'track'),selected.some(tagWarning),selected.some(hasConflict))
}
