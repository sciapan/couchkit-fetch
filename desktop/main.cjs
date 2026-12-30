const {app, BrowserWindow, ipcMain, session} = require('electron')
const {execFile} = require('node:child_process')
const path = require('node:path')
app.setName('CouchKit Fetch')
const credentials = require('./credentials.cjs')(app.getPath('userData'))
const validRequest = require('./requests.cjs')
let win, child
const demo = process.argv.includes('--demo')
const defaults = {prowlarr:'http://localhost:9696',transmission:'http://localhost:9091',username:'',key:'',password:''}
let config = defaults, live = false, warning = ''
let connectionAttempt = 0
let checkedConnection = null

function discardConnection() {
  connectionAttempt++
  checkedConnection = null
}

// A successful check alone must never change the active or saved settings.
async function checkConnection(fields) {
  discardConnection()
  const attempt = connectionAttempt
  const next = connectionDraft(fields)
  const result = await backend({op:'connect', config:next})
  if (attempt !== connectionAttempt) return {error:'Cancelled'}
  if (result !== true) return result
  checkedConnection = next
  return {attempt}
}

async function commitConnection(attempt) {
  if (!checkedConnection || attempt !== connectionAttempt)
    return {error:'Connection check expired. Choose Connect again.'}
  const next = checkedConnection
  discardConnection()
  try { warning = await credentials.saveConnection(next) }
  catch { warning = 'Connected for this session only. Could not save settings.' }
  config = next
  live = true
  return {warning}
}

function connectionDraft(fields){
  const next={}
  for(const name of Object.keys(defaults)){
    const value=fields[name]
    next[name]=name==='password'?value:value.trim()
  }
  if(fields.keepKey && next.prowlarr===config.prowlarr)next.key=config.key
  if(fields.keepPassword && next.transmission===config.transmission && next.username===config.username)
    next.password=config.password
  return next
}
// Probes run independently so a slow service cannot occupy the controller's request slot.
const probes=new Map()
function backend(payload) {
  const probe=payload.op==='health'?payload.service:null
  return new Promise(resolve => {
    if (probe ? probes.has(probe) : child) return resolve({error:'Wait for the previous request.'})
    const proc = execFile('/usr/bin/python3', ['-I','-B',path.join(__dirname,'bridge.py')],
      {timeout:probe?18000:105000, maxBuffer:16*1024*1024}, (err, out) => {
        if(probe)probes.delete(probe)
        else {
          if(child!==proc)return resolve({error:'Cancelled'})
          child=null
        }
        if (!err) {
          try {return resolve(JSON.parse(out))} catch {}
        }
        resolve({error:'Connection helper failed or timed out. Check Python 3 and service availability.'})
      })
    if(probe)probes.set(probe,proc)
    else child=proc
    proc.operation = payload.op
    proc.stdin.on('error',()=>{})
    proc.stdin.end(JSON.stringify(payload))
  })
}

let libraryBusy = false
function libraryRequest(data) {
  if (libraryBusy) return {error:'Library is busy.'}
  libraryBusy = true
  return new Promise(resolve => {
    const proc = execFile('/usr/bin/python3', ['-I','-B',path.join(__dirname,'library.py'),
      path.join(app.getPath('userData'),'library.json')], {maxBuffer:64*1024*1024}, (err,out)=>{
      libraryBusy = false
      if (!err) {
        try { return resolve(JSON.parse(out)) } catch {}
      }
      resolve({error:'Library helper failed. Check Python 3 and SQLite.'})
    })
    if(data.action==='commit'){
      const lines=require('node:readline').createInterface({input:proc.stderr})
      lines.on('line',line=>{
        try{
          const event=JSON.parse(line)
          if(!win.isDestroyed())win.webContents.send('import-progress',event)
        }catch{}
      })
    }
    proc.stdin.on('error',()=>{})
    proc.stdin.end(JSON.stringify(data))
  })
}
app.on('before-quit', event=>{ if(libraryBusy)event.preventDefault() })
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',()=>{win?.restore();win?.focus()})
  app.on('before-quit',()=>{
    child?.kill()
    for(const proc of probes.values())proc.kill()
  })
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(async()=>{
    if(!demo){
      try {
        const saved=await credentials.loadConnection()
        if(saved){config=saved;live=true}
      } catch {
        warning='Could not read saved connection settings. Check your desktop keyring or reconnect.'
      }
    }
    const local = session.defaultSession
    local.setPermissionRequestHandler((_wc,_p,cb)=>cb(false))
    local.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!details.url.startsWith('file:')}))
    win = new BrowserWindow({width:1280,height:800,fullscreen:!process.argv.includes('--windowed'),
      icon:path.join(__dirname,'couchkit-fetch.png'),backgroundColor:'#06140f',autoHideMenuBar:true,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')}})
    win.removeMenu()
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-navigate',e=>e.preventDefault())
    ipcMain.handle('couchkitFetch',async(e,data)=>{
      if (e.senderFrame!==win.webContents.mainFrame) throw Error('Unknown window')
      if (!validRequest(data)) return {error:'Invalid request. Check the fields and try again.'}
      if (data.op==='exit') {app.quit();return}
      if (data.op==='cancel') {
        discardConnection()
        if (child && ['search','connect'].includes(child.operation)) {
          child.kill()
          child = null
        }
        return
      }
      if (data.op==='library'&&!demo) return libraryRequest(data)
      if (data.op==='mode') return live?'live':demo?'demo':'choose'
      if (data.op==='settings'&&!demo) {
        const {key,password,...fields}=config
        return {...fields,keepKey:!!key,keepPassword:!!password,warning}
      }
      if (data.op==='connect'&&!demo) return checkConnection(data.fields)
      if (data.op==='commitConnection'&&!demo) return commitConnection(data.attempt)
      if(live && data.op==='health' && ['prowlarr','transmission'].includes(data.service))
        return backend({op:'health',service:data.service,config})
      if (!live || !['search','grab','queue','start','stop'].includes(data.op)) throw Error('Unavailable')
      return backend({...data,config})
    })
    win.loadFile(path.join(__dirname,'index.html'))
  })
}
