// Connection status and setup. Loaded before ui.js in both desktop and browser builds.
const services={prowlarr:'Prowlarr',transmission:'Transmission'}
const health={}
let confirmationTimer
function showHealth(name,error){
 const state=health[name]
 if(state.error===error)return
 state.error=error
 const pending=error===null
 const label=pending?'Checking':error?'Connection failed':'Connected'
 state.el.dataset.state=pending?'checking':error?'failed':'connected'
 state.el.textContent=(pending?'◌':error?'✕':'✓')+' '+services[name]
 state.el.setAttribute('aria-label',services[name]+': '+label)
 state.el.title=error||label
 if(page==='choose'&&token&&$('#connection')&&!busy)showIssues()
}
function showIssues(){
 const errors=Object.entries(services).flatMap(([name,label])=>{
  const error=health[name]?.error
  return error?[error.startsWith(label)?error:label+': '+error]:[]
 })
 if(msg.textContent && msg.textContent!==msg.dataset.issues)return
 msg.dataset.issues=errors.join(' ')
 msg.textContent=msg.dataset.issues
}
function showMode(connected=false){
 const mode=$('#mode')
 mode.replaceChildren()
 if(!token){
  mode.textContent='DEMO • SAMPLE DATA'
  return
 }
 for(const name of Object.keys(services)){
  const el=document.createElement('span')
  el.setAttribute('role','img')
  mode.append(el)
  health[name]={el,revision:0}
  showHealth(name,connected?'':null)
 }
 if(!connected)checkServices()
}
async function checkService(name) {
  const state = health[name]
  if (state.pending) return
  state.pending = true
  const revision = state.revision
  let error = ''
  try {
    await sendRequest('health', {service:name})
  } catch (e) {
    error = e.message
  } finally {
    state.pending = false
  }
  if (state !== health[name]) return
  if (state.revision === revision) showHealth(name, error)
  else if (state.error === null) return checkService(name)
}

async function checkServices() {
  if (!token || document.hidden) return
  await Promise.all(Object.keys(services).map(checkService))
}

function trackConnections() {
  setInterval(checkServices, 30000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkServices()
  })
}

function recordResult(name, op, error) {
  health[name].revision++
  // A rejected search or command does not establish that a service is down.
  // Verify reachability separately without repeating the original operation.
  if (error && op !== 'queue') {
    showHealth(name, null)
    checkService(name)
  } else {
    showHealth(name, error)
  }
}

let settingsAvailable=false, formReturn=false, fieldEditor=null
async function settings(){
 if(busy)return
 formReturn=nav.children.length?page:''
 busy=true
 let fields
 try{fields=await desktop.send({op:'settings'})}
 finally{busy=false}
 render('choose',undefined,fields.warning)
 if(token)showIssues()
 const form=document.createElement('div')
 form.id='connection'
 main.append(form)
 const inputs={}
 function group(title,items){
  const section=document.createElement('fieldset')
  const legend=document.createElement('legend')
  legend.textContent=title
  section.append(legend)
  form.append(section)
  for(const [name,label,hint] of items){
   const line=document.createElement('label')
   line.textContent=label
   const input=document.createElement('input')
   input.type=['key','password'].includes(name)?'password':'text'
   input.autocomplete='off'
   input.spellcheck=false
   input.value=fields[name]??''
   input.placeholder=hint||''
   input.onkeydown=e=>{
    if(!input.value&&['Backspace','Delete'].includes(e.key))input.oninput()
   }
   input.oninput=()=>{
    if(fieldEditor){fieldEditor.changed=true;return}
    if(name==='key')fields.keepKey=false
    if(name==='password')fields.keepPassword=false
    placeholders()
   }
   inputs[name]=input
   line.append(input)
   section.append(line)
  }
 }
 group('Prowlarr',[['prowlarr','URL'],['key','API key']])
 group('Transmission',[['transmission','URL'],['username','Username','Optional'],['password','Password']])
 function placeholders(){
  const url=inputs.prowlarr.value.trim()
  inputs.key.placeholder=fields.keepKey&&url===fields.prowlarr?'Saved key':
   /^http:\/\/(localhost|127\.0\.0\.1):9696\/?$/i.test(url)?'Auto-detect from local Podman':'Required'
  inputs.password.placeholder=fields.keepPassword&&inputs.transmission.value.trim()===fields.transmission&&
   inputs.username.value.trim()===fields.username?'Saved password':'Optional'
 }
 placeholders()
 const actions=document.createElement('div')
 actions.id='actions'
 main.append(actions)
 const connect=button(actions,'Connect',()=>{
  const values={keepKey:fields.keepKey,keepPassword:fields.keepPassword}
  for(const [name,input] of Object.entries(inputs))values[name]=input.value
  connectServices(form,values)
 })
 button(actions,'Library',()=>openLibrary(true))
 button(actions,formReturn?'Cancel':'Exit',leaveSettings)
 connect.focus()
}
async function connectServices(form, fields) {
  form.inert = true
  try {
    await read('Checking Prowlarr and Transmission…  B Cancel', async signal => {
      if (refreshing) await refreshing.catch(() => {})
      if (!signal.aborted) return desktop.send({op:'connect', fields})
    }, async check => {
      if (check.error) throw Error(check.error)
      msg.textContent = 'Saving connection…'
      const result = await desktop.send({op:'commitConnection', attempt:check.attempt})
      if (result.error) throw Error(result.error)
      start('live', true)
      if (result.warning) {
        msg.textContent = result.warning
        return
      }
      const hint = msg.textContent
      const confirmation = '✓ Connected to Prowlarr and Transmission'
      msg.textContent = confirmation
      const ticket = generation
      confirmationTimer = setTimeout(() => {
        if (ticket === generation && msg.textContent === confirmation) msg.textContent = hint
      }, 3000)
    })
  } finally {
    if (!busy) form.inert = false
  }
}

function leaveSettings(){
 if(formReturn==='library')return openLibrary()
 if(formReturn==='queue'||formReturn==='job')showQueue()
 else if(formReturn)showSearch()
 else desktop.send({op:'exit'})
}
function editField(input){
 const line=input.parentElement
 const marker=document.createComment('field')
 line.replaceWith(marker)
 const editor=document.createElement('div')
 editor.id='editor'
 editor.append(line)
 main.append(editor)
 const original=input.value
 function finish(save){
  const changed=fieldEditor.changed
  fieldEditor=null
  if(!save)input.value=original
  else if(changed||original!==input.value)input.oninput()
  marker.replaceWith(line)
  editor.remove()
  hints()
  input.focus()
 }
 fieldEditor={finish,input}
 keyboard(editor)
 hints()
 $('#keys button').focus()
}
function setupAction(k,current){
 if(fieldEditor){
  if(!$('#editor').contains(current))return $('#keys button').focus()
  if(k==='Escape'||k==='Y')return fieldEditor.finish(k==='Y')
  if(k==='X')return type('Backspace')
  if(k==='Enter')return current.tagName==='INPUT'?fieldEditor.finish(true):current.click()
  if(current.tagName==='INPUT'){
   if(k==='ArrowDown')$('#keys button').focus()
  }else if(k.startsWith('Arrow'))moveKey(current,k==='ArrowRight'?1:k==='ArrowLeft'?-1:0,k==='ArrowDown'?1:k==='ArrowUp'?-1:0)
  return
 }
 const fields=[...main.querySelectorAll('input')]
 const actions=$('#actions').children
 if(k==='Escape')return formReturn?leaveSettings():actions[actions.length-1].focus()
 if(k==='X')return toggleText()
 const i=fields.indexOf(current)
 if(i<0&&!$('#actions').contains(current))return actions[0].focus()
 if(k==='Enter')return i>=0?editField(current):current.click()
 if(i>=0){
  if(k==='ArrowUp')fields[i-1]?.focus()
  if(k==='ArrowDown')(fields[i+1]??actions[0]).focus()
  return
 }
 if(k==='ArrowUp')fields.at(-1).focus()
 if(k==='ArrowDown'||k==='ArrowRight')current.nextElementSibling?.focus()
 if(k==='ArrowLeft')current.previousElementSibling?.focus()
}
