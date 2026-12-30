// Only the main process handles stored credentials. Preserve the existing formats.
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')

function privateWrite(file,data){
  const temp=file+'.'+randomUUID()+'.tmp'
  try {
    fs.writeFileSync(temp,data,{mode:0o600,flag:'wx'})
    fs.renameSync(temp,file)
  } finally {
    fs.rmSync(temp,{force:true})
  }
}

async function encrypt(safeStorage,value){
  if(!await safeStorage.isAsyncEncryptionAvailable() ||
     safeStorage.getSelectedStorageBackend()==='basic_text')return null
  return safeStorage.encryptStringAsync(value)
}

async function decrypt(safeStorage,bytes){
  const {result}=await safeStorage.decryptStringAsync(bytes)
  return result
}

module.exports=function credentials(directory,safeStorage=require('electron').safeStorage){
  const preference=path.join(directory,'connection')
  return {
    preference,
    async loadConnection(defaults){
      if(!fs.existsSync(preference))return null
      const saved=fs.readFileSync(preference,'utf8')
      if(saved==='podman')return defaults
      const record=JSON.parse(saved)
      if(!record.encrypted)return {...defaults,...record}
      return JSON.parse(await decrypt(safeStorage,Buffer.from(record.encrypted,'base64')))
    },
    async saveConnection(next){
      let record=next
      if(next.key||next.password){
        const bytes=await encrypt(safeStorage,JSON.stringify(next))
        if(!bytes)return 'Connected for this session only. Unlock your desktop keyring to save credentials.'
        record={encrypted:bytes.toString('base64')}
      }
      privateWrite(preference,JSON.stringify(record))
      return ''
    }
  }
}
