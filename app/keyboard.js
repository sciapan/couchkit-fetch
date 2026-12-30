let preferredX=null
function keyboard(parent=main,layout=0){
 const grid=document.createElement('div')
 grid.id='keys'
 parent.append(grid)
 preferredX=null
 const symbols=['!@#$%^&*()_+', '~`|{}[]<>?=', String.raw`'"\;,:/.-`,'€£¥']
 const latin=['1234567890-.','qwertyuiop','asdfghjkl','zxcvbnm:/_']
 const layouts=[latin,latin.map(r=>r.toUpperCase()),symbols]
 if(page==='library')layouts.push(['ё1234567890-.','йцукенгшщзхъ','фывапролджэ','ячсмитьбю'])
 const rows=fieldEditor?layouts[layout]:ru?['ё1234567890-.','йцукенгшщзхъ','фывапролджэ','ячсмитьбю']:
               ['1234567890-.','qwertyuiop','asdfghjkl','zxcvbnm']
 grid.style.setProperty('--columns',rows[0].length)
 for(const letters of rows){
  const line=document.createElement('div')
  grid.append(line)
  for(const c of letters)button(line,c,()=>type(c))
 }
 const controls=document.createElement('div')
 controls.className='controls'
 grid.append(controls)
 if(fieldEditor)button(controls,['ABC','#+=',layouts.length===4?'АБВ':'abc','abc'][layout],()=>{
  grid.remove()
  keyboard(parent,(layout+1)%layouts.length)
  $('.controls button').focus()
 })
 else button(controls,ru?'ABC':'АБВ',()=>{
  ru=!ru
  keyIndex=0
  render('keys')
  $('.controls button').focus()
 })
 button(controls,'Clear',()=>{if(fieldEditor)fieldEditor.input.value='';else draft='';type('')})
 button(controls,'Space',()=>type(' ')).className='space'
 button(controls,'⌫',()=>type('Backspace'))
 if(fieldEditor)button(controls,'Done',()=>fieldEditor.finish(true))
 else button(controls,'Search',search)
 grid.addEventListener('focusin',e=>{
  if(!fieldEditor)keyIndex=[...grid.querySelectorAll('button')].indexOf(e.target)
  preferredX=null
 })
}
function moveKey(current,dx,dy){
 if(dx){
  const target=dx<0?current.previousElementSibling:current.nextElementSibling
  target?.focus()
  return
 }
 const row=current.parentElement
 const adjacent=dy<0?row.previousElementSibling:row.nextElementSibling
 if(!adjacent){
  if(dy<0&&!fieldEditor)focusAt(0)
  return
 }
 // Preserve the column across staggered rows and wide controls.
 const rect=current.getBoundingClientRect()
 const x=preferredX??(rect.left+rect.width/2)
 function distance(el){
  const box=el.getBoundingClientRect()
  return Math.max(0,box.left-x,x-box.right)
 }
 const target=[...adjacent.children].reduce((a,b)=>distance(a)<=distance(b)?a:b)
 target.focus()
 preferredX=x
}
function showDraft(){
 msg.textContent=draft+'▏'
 msg.scrollTop=msg.scrollHeight
}
function type(c){
 if(fieldEditor){
  fieldEditor.changed=true
  const input=fieldEditor.input
  input.value=c==='Backspace'?input.value.slice(0,-1):input.value+c
  input.scrollLeft=input.scrollWidth
  return
 }
 draft=c==='Backspace'?draft.slice(0,-1):(draft+c).slice(0,160)
 showDraft()
}
