const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('couchkitFetch',{send:data=>ipcRenderer.invoke('couchkitFetch',data)})
