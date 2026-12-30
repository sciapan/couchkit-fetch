function hints(){
 if(fieldEditor)return renderHints(['✚ Move','A Type','X Delete','Y Done','B Cancel'])
 if(page==='library')return libraryHints()
 const actions=page==='keys'?['X Delete','Y Search']:page==='search'&&results.length?['Y Sort']:page==='queue'?['Y Refresh']:[]
 if(page==='search')actions.push(body.classList.contains('large')?'X Standard text':'X Larger text')
 const controls=page==='choose'
  ?['✚ Move','A Select','B Back','X Text size']
  :['✚ Move','A Select',page==='keys'?'B Cancel edits':'B Back',...actions,...(nav.children.length?['LB/RB Views']:[]),...(desktop?['Start Exit']:[])]
 renderHints(controls)
 if(page==='choose')$('footer').append('Type or paste directly into a field')
}
function renderHints(controls){
 $('footer').replaceChildren()
 for(const hint of controls){
  const [key,...label]=hint.split(' ')
  const b=document.createElement('b');b.textContent=key
  b.className=key==='✚'?'pad':key.length>1?'wide':''
  const group=document.createElement('span')
  group.append(b,label.join(' '))
  $('footer').append(group)
 }
}
let exitOrigin
function openExit(){
 exitOrigin=[page,[...document.querySelectorAll('button')].indexOf(document.activeElement)]
 render('exit')
}
function closeExit(){
 if(exitOrigin[0]==='library')return libraryResume()
 render(...exitOrigin)
 if(page==='queue')refresh()
}
function back(){
 if(page==='exit')return closeExit()
 if(desktop&&page==='search')return openExit()
 if(page==='keys'){editing=false;draft=query}
 if(page==='queue')return showSearch()
 if(page==='job')render('queue',selection+nav.children.length)
 else if(page==='grab')render('search',selection+1+nav.children.length)
 else render('search')
}
function act(k){
 if(busy){
  if(k==='Escape'&&pendingRead)cancelRead()
  return
 }
 if(page==='library')return libraryAction(k)
 if(page==='choose')return setupAction(k,document.activeElement)
 if(desktop&&k==='Menu'&&page!=='choose'&&page!=='exit')return openExit()
 const current=document.activeElement,i=[...document.querySelectorAll('button')].indexOf(current)
 if(k==='Escape')return back()
 if((page==='choose'||page==='exit')&&(k==='LB'||k==='RB'))return
 if(k==='LB')return showSearch()
 if(k==='RB')return settingsAvailable&&['queue','job'].includes(page)?openLibrary():showQueue()
 if(k==='X'&&(page==='search'||page==='choose'))return toggleText()
 if(k==='X'&&page==='keys')return type('Backspace')
 if(k==='Y'){
  if(page==='keys')return search()
  if(page==='queue')return refresh()
  if(page==='search'&&results.length){sort=(sort+1)%sorts.length;render('search',i<=nav.children.length?i:undefined)}
  return
 }
 if(k==='X')return
 if(k==='Enter')return current.closest('button')?.click()
 if(!k.startsWith('Arrow'))return
 const dx=k==='ArrowLeft'?-1:k==='ArrowRight'?1:0
 const dy=k==='ArrowUp'?-1:k==='ArrowDown'?1:0
 if(page==='keys'){
  if(i>=nav.children.length)return moveKey(current,dx,dy)
  if(dy>0)return focusAt(nav.children.length+keyIndex)
 }
 if(nav.contains(current)){
  if(dx)focusAt(Math.max(0,Math.min(nav.children.length-1,i+dx)))
  if(dy>0)focusAt(nav.children.length)
  return
 }
 if(!dy)return
 if(current===main.querySelector('h2')){
  if(dy<0&&main.scrollTop===0)return focusAt(page==='job'?1:0)
  if(dy>0&&current.getBoundingClientRect().bottom<=main.getBoundingClientRect().bottom)return focusAt(nav.children.length)
  main.scrollBy(0,dy*main.clientHeight*.75)
  return
 }
 if(i===nav.children.length&&dy<0&&nav.children.length){
  if(main.scrollTop>0&&(page==='grab'||page==='job')){
   main.querySelector('h2').focus({preventScroll:true})
   main.scrollBy(0,-main.clientHeight*.75)
   return
  }
  return focusAt(page==='queue'||page==='job'?1:0)
 }
 focusAt(i+dy)
}
window.onkeydown=e=>{
 if(busy){
  if(e.key==='Escape'&&!e.repeat)act('Escape')
  e.preventDefault()
  return
 }
 if(page==='choose'||page==='library'){
  if(e.target.tagName==='INPUT'&&['ArrowLeft','ArrowRight'].includes(e.key))return
  if(fieldEditor&&e.target.tagName!=='INPUT'&&!e.ctrlKey&&!e.metaKey&&(e.key.length===1||e.key==='Backspace')){
   e.preventDefault();return type(e.key)
  }
 }
 if(e.ctrlKey||e.altKey||e.metaKey)return
 if(page==='keys'&&e.key==='Enter'&&e.shiftKey){e.preventDefault();return search()}
 if(e.key==='F3'&&!e.repeat){e.preventDefault();toggleText();return}
 if(e.key==='F2'){e.preventDefault();return act('Y')}
 if(page==='keys'&&(e.key.length===1||e.key==='Backspace')){e.preventDefault();type(e.key);return}
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','Escape'].includes(e.key)){
  e.preventDefault();if(!e.repeat||e.key.startsWith('Arrow'))act(e.key)
 }
}
let held='',repeat=0
function poll(t){
 const pad=[...(navigator.getGamepads?.()||[])].find(Boolean)
 const map={2:'X',3:'Y',9:'Menu',0:'Enter',1:'Escape',4:'LB',5:'RB',12:'ArrowUp',13:'ArrowDown',14:'ArrowLeft',15:'ArrowRight'}
 let k=''
 if(pad&&document.hasFocus()){
  k=map[Object.keys(map).find(i=>pad.buttons[i]?.pressed)]||''
  const [x,y]=pad.axes
  if(!k)k=y<-.6?'ArrowUp':y>.6?'ArrowDown':x<-.6?'ArrowLeft':x>.6?'ArrowRight':''
 }
 if(k&&(k!==held||(k.startsWith('Arrow')&&t>repeat))){act(k);repeat=t+(k===held?150:420)}
 held=k;requestAnimationFrame(poll)
}
