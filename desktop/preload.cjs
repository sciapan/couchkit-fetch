const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('couchkitFetch',{
  send:data=>ipcRenderer.invoke('couchkitFetch',data),
  onImportProgress:callback=>{
    const listener=(_event,progress)=>callback(progress)
    ipcRenderer.on('import-progress',listener)
    return ()=>ipcRenderer.removeListener('import-progress',listener)
  }
})
