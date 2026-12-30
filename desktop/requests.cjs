// Reject malformed requests before invoking helpers or reading the keyring.
// The library helper independently checks file identities and recomputes plans.
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const text=(value,limit=4096)=>typeof value==='string'&&value.length<=limit&&!value.includes('\0')
const method=value=>['Hardlink','Copy','Move'].includes(value)
const only=(obj,fields)=>object(obj)&&Object.keys(obj).every(key=>fields.includes(key))
const fields={
  settings:[],scan:[],kodiPreview:[],kodiUndoPreview:[],kodiSetup:['plan'],kodiUndo:['plan'],
  save:['settings'],
  preview:['items','tv','music','method'],commit:['items','tv','music','method','plan']
}

function validLibrary(data){
  const {action,settings,items,plan}=data
  if(typeof action!=='string'||!Object.hasOwn(fields,action)||
     !only(data,['op','action',...fields[action]]))return false
  if(action==='save'){
    return only(settings,['root','sources','id'])&&text(settings.root)&&
      Array.isArray(settings.sources)&&settings.sources.length<=256&&
      settings.sources.every(s=>only(s,['path','method'])&&text(s.path)&&method(s.method))
  }
  if(action==='kodiSetup'||action==='kodiUndo')return object(plan)&&text(plan.root)
  if(action==='commit'&&(!object(plan)||!Array.isArray(plan.files)))return false
  if(action==='preview'||action==='commit'){
    if(typeof data.tv!=='boolean'||!method(data.method)||!Array.isArray(items)||
       !items.length||items.length>10000)return false
    if(data.music===true)return !data.tv&&items.every(album=>
      only(album,['artist','album','year','tracks'])&&
      ['artist','album','year'].every(k=>text(album[k]))&&
      Array.isArray(album.tracks)&&album.tracks.length>0&&album.tracks.every(track=>
        only(track,['path','stamp'])&&text(track.path)&&text(track.stamp)))
    return data.music===undefined&&items.every(item=>
        only(item,['path','stamp','size','selected','extra','title','year','season','episode'])&&
        ['path','stamp','title','year','season','episode'].every(k=>text(item[k]))&&
        typeof item.selected==='boolean'&&typeof item.extra==='boolean'&&Number.isSafeInteger(item.size))
  }
  return true
}

module.exports=function valid(data){
  if(!object(data)||typeof data.op!=='string')return false
  switch(data.op){
    case 'library':return validLibrary(data)
    case 'connect':return object(data.fields)&&
      ['prowlarr','transmission','key','username','password'].every(k=>text(data.fields[k],8192))&&
      ['keepKey','keepPassword'].every(k=>typeof data.fields[k]==='boolean')
    case 'commitConnection':return Number.isSafeInteger(data.attempt)
    case 'search':return text(data.query,160)
    case 'grab':return text(data.guid,16384)&&Number.isSafeInteger(data.indexerId)
    case 'health':return ['prowlarr','transmission'].includes(data.service)
    case 'start':case 'stop':return text(data.id,40)&&data.id.length===40
    case 'queue':case 'mode':case 'cancel':case 'settings':case 'exit':return true
    default:return false
  }
}
