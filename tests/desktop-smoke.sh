#!/bin/bash
# Exercise an isolated, unpacked build without connecting to any services.
set -eu
cd "$(dirname "$0")/.."
mkdir -p work
test_home=$(mktemp -d "$PWD/work/smoke.XXXXXXXX")
trap 'rm -rf -- "$test_home"' EXIT
export HOME="$test_home" XDG_DATA_HOME="$test_home/.local/share"
export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache"
tar xzf dist/couchkit-fetch-linux-x64.tar.gz -C "$HOME"
bash "$HOME/couchkit-fetch/install.sh"
desktop-file-validate "$HOME/.local/share/applications/couchkit-fetch.desktop"
python3 -B - <<'PYTHON'
import sys
from pathlib import Path
sys.path.insert(0, 'tests')
from music_test import tagged
folder = Path.home() / 'Review' / 'Band - Essentials (2025)'
folder.mkdir(parents=True)
for n in range(1, 33):
    (folder / f'{n:02}.mp3').write_bytes(tagged(TALB='Essentials' if n <= 30 else 'Other',
                                               TPE1='Band', TIT2=f'Title {n}', TRCK=str(n)))
PYTHON
cd "$HOME/.local/share/couchkit-fetch"
# Inject controller actions explicitly so physical input cannot steer the hidden test window.
echo 'Object.defineProperty(navigator,"getGamepads",{value:()=>[]})' >> resources/app/controls.js
# Exercise cancellation through real IPC without touching the user's services.
cat > resources/app/bridge.py <<'PYTHON'
import json, sys, time
data = json.load(sys.stdin)
if data['op'] == 'health':
    time.sleep(.25)
    print('true')
    sys.exit()
if data['op'] == 'queue':
    print(json.dumps({'error':'Transmission: unavailable'}))
    sys.exit()
if data['op'] == 'connect':
    if data['config']['key']:
        time.sleep(30)
    print('true')
    sys.exit()
print(json.dumps({'error': 'Unexpected test request'}))
PYTHON
mkdir -p "$HOME/Review"/{Mixed,Extras,Season,Discography/First,Discography/Second}
touch "$HOME/Review/Discography/First/01 - Start.flac" "$HOME/Review/Discography/First/cover.jpg"
touch "$HOME/Review/Discography/Second/01 - End.mp3"
touch "$HOME/Review/Mixed/Film.2022.mkv" "$HOME/Review/Mixed/Story.S02E01.mkv" "$HOME/Review/Extras/Sample.mkv"
for n in {01..12}; do touch "$HOME/Review/Season/Series.S01E$n.mkv"; done
mkdir -p "$HOME/Music" "$HOME/Videos/Collection"
truncate -s 4M "$HOME/Videos/Collection/First.2020.mkv"
touch "$HOME/Videos/Collection/First.2020.mkv" "$HOME/Videos/Collection/Second.2021.mp4"
mkdir -p "$HOME/Downloads/CouchKit/complete/Show"
touch "$HOME/Downloads/CouchKit/complete/Show/Show.S01E01.mkv" "$HOME/Downloads/CouchKit/complete/Show/Show.S01E02.mkv"
mkdir -p "$HOME/bin" "$HOME/.var/app/tv.kodi.Kodi/data/userdata"
export PATH="$HOME/bin:$PATH"
cat > "$HOME/bin/flatpak" <<'FAKE'
#!/bin/bash
case "$1" in
  ps) exit 0 ;;
  info) if grep -qs "Library:ro" "$XDG_DATA_HOME/flatpak/overrides/tv.kodi.Kodi"; then echo read-only; else echo hidden; fi ;;
  override) test "$2" = --user && test "$3" = "--filesystem=$HOME/Media/Library:ro" && test "$4" = tv.kodi.Kodi &&
    mkdir -p "$XDG_DATA_HOME/flatpak/overrides" &&
    printf '[Context]\nfilesystems=%s/Media/Library:ro;\n' "$HOME" > "$XDG_DATA_HOME/flatpak/overrides/tv.kodi.Kodi" ;;
  *) exit 1 ;;
esac
FAKE
chmod +x "$HOME/bin/flatpak"
cat >> resources/app/main.cjs <<'JS'
app.on('browser-window-created',(_,w)=>{
 w.webContents.setBackgroundThrottling(false)
 w.hide()
 w.webContents.on('did-finish-load',async()=>{
  try{
   w.webContents.debugger.attach()
   await w.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled",{enabled:true})
   const report=await w.webContents.executeJavaScript(`(async()=>{
    const assert=(v,n)=>{if(!v)throw Error(n)}
    const wait=t=>new Promise(resolve=>setTimeout(resolve,t))
    await wait(400)
    for(let tick=0;tick<60&&!main.children.length;tick++)await wait(50)
    if(!${demo}){
    assert(page==='choose','First launch '+page+' '+msg.textContent)
    const labels=()=>[...document.querySelectorAll('#actions button')].map(el=>el.textContent).join(',')
    assert(labels()==='Connect,Organize,Exit','Welcome actions')
    const settle=async()=>{for(let i=0;i<100&&busy;i++)await wait(25)}
    act('ArrowRight');act('Enter');await settle()
    assert(page==='library'&&main.querySelector('input').value.includes('complete'),'Offline library settings · '+page+' · '+msg.textContent+' · '+document.activeElement.tagName)
    const hintsText=()=>[...document.querySelectorAll('footer span')].map(el=>el.textContent).join(',')
    assert(hintsText()==='✚Move,ASelect,BBack,YSave,StartExit','Offline settings hints')
    assert(main.textContent.includes('Kodi can recognize')&&main.textContent.includes('scans for videos')&&main.textContent.includes('separate sources'),'Library guidance')
    act('ArrowDown')
    for(const hint of ['Keep seeding','separate copy','stops seeding']){
     assert(document.activeElement.textContent.includes(hint),'Method guidance '+hint)
     act('Enter')
    }
    act('ArrowUp')
    act('Enter')
    assert(hintsText()==='✚Move,AType,XDelete,YDone,BCancel','Library editor hints')
    act('X');act('Escape')
    assert(main.querySelector('input').value.endsWith('complete'),'Cancel path edit')
    assert(!main.querySelector('input[type=password]'),'Library setup needs no credentials')
    const findButton=label=>[...main.querySelectorAll('button')].find(el=>el.textContent.startsWith(label))
    findButton('Save and review Kodi setup').focus()
    act('Enter');await settle()
    assert(document.activeElement.textContent==='Back to settings','First-run Kodi preview '+msg.textContent)
    assert(!(await libraryCall('kodiPreview')).folders.some(f=>f.registered),'Save and preview does not grant or register')
    act('Escape')
    const kodiButton=()=>[...main.querySelectorAll('button')].find(el=>el.textContent.startsWith('Set up Kodi'))
    kodiButton().focus();act('Enter');await settle()
    assert(document.activeElement.textContent==='Back to settings','Kodi safe focus '+msg.textContent)
    act('Escape')
    assert(document.activeElement===kodiButton(),'Kodi cancel restores focus')
    act('Enter');await settle()
    act('ArrowDown');act('Enter');await settle()
    assert(kodiButton()?.textContent.includes('all three media sources'),'Kodi setup '+msg.textContent)
    act('ArrowDown');act('Enter');await settle()
    assert(document.activeElement.textContent==='Back to settings'&&main.textContent.includes('Remove the read-only'),'Undo preview')
    act('Escape')
    assert(document.activeElement.textContent.startsWith('Undo Kodi setup'),'Undo cancel')
    act('Enter');await settle()
    act('ArrowDown');act('Enter');await settle()
    const afterUndo=await libraryCall('kodiPreview')
    assert(afterUndo.access==='hidden'&&afterUndo.folders.every(f=>!f.registered&&f.created),'Undo sources and access')
    act('Y');await settle()
    assert(page==='library'&&inventory.groups.length===2,'Saved offline library settings')
    act('Enter')
    assert(document.activeElement.textContent.includes('Hardlink'),'Transmission default')
    act('Enter')
    assert(wizard.tv&&wizard.show.title==='Show','Recognize TV batch')
    act('Menu');act('Escape')
    assert(page==='library'&&document.activeElement.textContent.includes('Review'),'Restore wizard')
    act('Y');await settle()
    act('ArrowDown');act('ArrowDown');act('Enter');await settle()
    assert(inventory.groups.length===1&&main.textContent.includes('Ready to organize · 1')&&!findButton('Show'),'Commit season · '+msg.textContent)
    act('Enter')
    assert(document.activeElement.textContent.includes('Copy'),'Preferred copy')
    act('Enter')
    assert(wizard.files.length===2&&!wizard.tv,'Movie batch')
    act('Enter');await settle()
    assert(msg.textContent.includes('3 / 3'),'Preview · '+msg.textContent)
    const events=[]
    const stopProgress=desktop.onImportProgress(event=>events.push(event))
    act('ArrowDown');act('ArrowDown');act('Enter');await settle()
    stopProgress()
    assert(events.some(e=>e.count===2&&e.total===4194304&&e.done===e.total),'Progress over IPC')
    assert(!inventory.groups.length&&main.textContent.includes('Everything is organized.')&&
           document.activeElement.textContent==='Library settings'&&main.querySelectorAll('button').length===2,'Commit batch · '+msg.textContent)
    act('Escape');await settle()
    act('ArrowRight');act('Enter');await settle()
    assert(main.textContent.includes('Everything is organized.'),'Organize reopens saved sources')
    act('Enter');await settle()
    const paths=[...main.querySelectorAll('input')]
    paths[0].value='~/Review';paths[0].oninput()
    paths[1].value='~/Offline';paths[1].oninput()
    act('Y');await settle()
    assert(findButton('Retry scan')&&main.textContent.includes('Scan incomplete')&&!main.textContent.includes('Everything is organized.'),'Offline source recovery')
    findButton('Edit source 2').click();await settle()
    assert(document.activeElement.value==='~/Offline','Edit correct source')
    act('Escape');await settle()
    findButton('Discography').click();act('Enter')
    assert(msg.textContent.includes('2 of 2 albums'), 'Album selection '+msg.textContent)
    act('ArrowDown');act('Enter')
    assert(msg.textContent.includes('0 of 2 albums'),'Deselect all')
    act('ArrowDown');act('Enter')
    assert(msg.textContent.includes('1 of 2 albums'),'Choose one album')
    act('ArrowDown');act('Enter')
    assert(main.textContent.includes('Missing tags')&&main.textContent.includes('Start.flac'),'Track list')
    const artist=main.querySelector('input')
    artist.value='Test Artist';artist.oninput()
    act('Y');act('Y');await settle()
    assert(main.textContent.includes('Music/Test Artist/First/01 - Start.flac')&&main.textContent.includes('cover.jpg'),'Album preview '+msg.textContent)
    act('Enter');act('Enter');await settle()
    assert(!findButton('Test Artist')&&findButton('Discography').textContent.includes('1 album'),'Partial discography '+msg.textContent)
    findButton('Discography').click();act('Enter')
    assert(msg.textContent.includes('Album details'),'Single album skips selection')
    act('Escape');act('Escape')
    findButton('Band - Essentials').click();act('Enter')
    assert(wizard.albums.length===1&&main.textContent.includes('32 tracks')&&main.textContent.includes('Album tags differ'),'Folder default')
    assert(main.textContent.includes('Other · 2 tracks')&&main.textContent.includes('Essentials · 30 tracks'),'Tag counts')
    act('Y');await settle()
    assert(main.textContent.includes('Album tags differ')&&main.textContent.includes('Essentials (2025)/32 - Title 32.mp3'),'Combined preview')
    act('Escape');act('ArrowDown');act('Enter')
    assert(wizard.albums.length===2&&wizard.albums[1].files.length===2,'Split by tag')
    act('Y');await settle()
    assert(main.textContent.includes('Other (2025)/32 - Title 32.mp3'),'Split preview '+msg.textContent)
    act('Escape');findButton('Keep as one album').click()
    assert(wizard.albums.length===1&&wizard.albums[0].files.length===32,'Undo split')
    act('Escape');act('Escape')
    findButton('Extras').click();act('Enter');act('Y')
    assert(!wizard.files[0].selected&&document.activeElement.textContent==='Include file','Sample stays excluded')
    act('Enter');assert(wizard.files[0].selected,'Explicit sample inclusion')
    act('Escape');act('Escape')
    findButton('Mixed').click();act('Enter');act('Y')
    assert(document.activeElement.dataset.file.endsWith('Film.2022.mkv')&&msg.textContent.includes('Film.2022'),'Mixed batch error focus')
    act('ArrowDown');act('Enter');act('Y');await settle()
    assert(msg.textContent.includes('3 / 3'),'Exclude movie and review episode')
    act('Escape');act('Escape');act('Escape')
    assert(document.activeElement===findButton('Mixed'),'Return to same group')
    act('Y');await settle()
    assert(document.activeElement===findButton('Mixed'),'Refresh restores focus')
    act('Escape');await settle()
    assert(page==='choose','Return to setup')
    const fields=[...main.querySelectorAll('input')]
    assert(document.activeElement.textContent==='Connect','Default action')
    assert(fields[0].value==='http://localhost:9696'&&fields[2].value==='http://localhost:9091','Default endpoints')
    for(const field of [...fields].reverse()){
     act('ArrowUp')
     assert(document.activeElement===field,'Up follows field order')
    }
    act('Enter')
    act('X');act('Escape')
    assert(fields[0].value==='http://localhost:9696','Cancel URL edit')
    act('ArrowDown');act('Enter');act('Enter');act('Y')
    assert(fields[1].value==='1'&&fields[1].type==='password','Masked controller input')
    for(const field of fields.slice(2)){
     act('ArrowDown')
     assert(document.activeElement===field,'Down follows field order')
    }
    act('ArrowDown')
    act('Enter');await wait(80)
    assert(busy,'Pending check')
    act('Escape')
    assert(!busy&&page==='choose','Cancel connection check')
    act('ArrowRight')
    assert(document.activeElement.textContent==='Organize','Organize beside Connect')
    act('ArrowRight')
    assert(document.activeElement.textContent==='Exit','Exit after Organize')
    act('ArrowLeft')
    act('ArrowLeft')
    fields[1].value=''
    fields[1].oninput()
    act('Enter')
    for(let i=0;i<50&&busy;i++)await wait(50)
    assert(page==='search'&&token&&results.length===0,'Live search')
    assert(main.querySelector('.empty-search'),'Initial search artwork')
    const sofa=new Image();sofa.src='sofa.webp';await sofa.decode()
    const states=()=>[...document.querySelectorAll('#mode span')].map(el=>el.dataset.state).join(',')
    assert(states()==='connected,connected'&&msg.textContent.includes('Connected to Prowlarr and Transmission'),'Connection receipt')
    const oldCheck=checkServices()
    const rejection=await request('grab',{guid:'test',indexerId:1}).catch(e=>e.message)
    assert(rejection==='Unexpected test request'&&states()==='checking,connected','Rejected command triggers verification')
    await request('queue').catch(()=>{})
    assert(states().endsWith(',failed'),'Independent Transmission failure')
    await oldCheck
    assert(states()==='connected,failed','Ignore stale health reply and verify rejected command')
    nav.lastChild.click();await wait(80)
    assert(msg.textContent.includes('Transmission: unavailable'),'Service details in settings')
    await checkServices()
    assert(states()==='connected,connected'&&!msg.textContent,'Recovery')
    assert(page==='choose'&&main.querySelector('h2').textContent==='Connection settings','Reopen settings')
    assert(labels()==='Connect,Organize,Cancel','Settings actions')
    // Hold a successful result after the helper finishes but before the UI accepts it.
    const originalRead=read
    const previous=await desktop.send({op:'settings'})
    let releaseCheck,checked
    read=(label,fetchData,apply)=>originalRead(label,async signal=>{
      checked=await fetchData(signal)
      await new Promise(resolve=>{releaseCheck=resolve})
      return checked
    },apply)
    main.querySelector('input').value='http://localhost:9697'
    act('Enter')
    for(let i=0;i<50&&!releaseCheck;i++)await wait(40)
    assert(releaseCheck&&checked.attempt&&busy,'Validation finished before cancellation')
    act('Escape')
    releaseCheck()
    read=originalRead
    await wait(30)
    const unchanged=await desktop.send({op:'settings'})
    assert(unchanged.prowlarr===previous.prowlarr&&msg.textContent.includes('cancelled'),'Late cancel leaves settings unchanged')
    assert((await desktop.send({op:'commitConnection',attempt:checked.attempt})).error,'Cancelled result cannot be committed')
    act('Escape')
    assert(page==='search','Leave settings')
    start('live')
    assert(states()==='checking,checking','Saved connection pending')
    for(let i=0;i<50&&states().includes('checking');i++)await wait(50)
    assert(states()==='connected,connected','Saved connection verified')
    return 'PASS: offline Organize, album selection, TV and movie batches, welcome, cancellation, live connection, independent status, recovery and settings'
    }
    assert(page==='search'&&results.length===4&&!token&&!settingsAvailable,'Explicit demo flag')
    act('Y')
    assert(results[0].size<results[1].size,'Sort')
    act('Enter')
    assert(page==='keys','Keyboard')
    function checkColumn(expected){
     document.querySelector('#keys button').focus()
     act('ArrowDown')
     for(let i=0;i<5;i++)act('ArrowRight')
     const middle=document.activeElement
     act('ArrowUp')
     assert(expected.includes(document.activeElement.textContent),'Up landed on '+document.activeElement.textContent+' instead of '+expected)
     act('ArrowDown')
     assert(document.activeElement===middle,'Down returns to original key')
     document.querySelector('#keys button').focus()
    }
    checkColumn(['7'])
    const letters=()=>[...document.querySelectorAll('#keys>div')].slice(1,4).map(r=>r.textContent).join('/')
    assert(letters()==='qwertyuiop/asdfghjkl/zxcvbnm','English rows')
    for(let i=0;i<4;i++)act('ArrowDown')
    act('Enter')
    assert(letters()==='йцукенгшщзхъ/фывапролджэ/ячсмитьбю','Russian rows')
    assert(document.querySelector('#keys button').textContent==='ё','Yo key')
    checkColumn(['5','6'])
    document.querySelector('.controls button').focus()
    act('ArrowRight');act('ArrowRight')
    assert(document.activeElement.textContent==='Space','Wide space')
    act('ArrowUp')
    const original=document.activeElement
    act('ArrowDown');act('ArrowUp')
    assert(document.activeElement===original,'Vertical alignment')
    act('Enter');assert(draft===original.textContent,'Russian input')
    act('X');act('ArrowDown');act('ArrowLeft');act('ArrowLeft');act('Enter')
    assert(!ru,'Switch back')
    type('s');type('i');type('t');act('X');act('Y');await wait(50)
    assert(query==='si'&&results.length===1,'Delete and submit')
    act('Enter');assert(page==='grab','Grab confirmation')
    act('Escape');act('RB');await wait(50)
    assert(document.activeElement.textContent.includes('Sintel'),'First transfer focused')
    const before=jobs[0].percentDone
    await wait(3700)
    assert(document.activeElement.textContent.includes('Sintel')&&jobs[0].percentDone>before,'Progress refresh '+[document.hidden,document.hasFocus(),activeJob,jobs[0].percentDone])
    {
      const originalRequest=request
      const writes=[]
      request=async(op,data)=>{
        if(op==='start'||op==='stop')writes.push(op)
        return originalRequest(op,data)
      }
      for(const changed of ['paused','removed']){
        act('Enter')
        const transfer=demo[0]
        if(changed==='paused')transfer.status=0
        else demo.shift()
        act('ArrowDown');act('Enter');await wait(60)
        assert(!writes.length&&page==='queue'&&msg.textContent.includes('Transfer changed'),'Skip stale action: '+changed)
        if(changed==='removed')demo.unshift(transfer)
        transfer.status=4
        await refresh()
        act('ArrowDown')
      }
      request=originalRequest
    }
    for(const status of [0,4]){
      act('Enter');act('ArrowDown');act('Enter');await wait(60)
      assert(jobs[0].status===status,'Pause or resume')
    }
    act('LB')
    assert(document.activeElement.textContent.includes('Sintel'),'Result focus restored')
    const press=(...keys)=>keys.forEach(act)
    const focused=()=>document.activeElement
    query='';start('demo')
    focusAt(nav.children.length)
    press('ArrowRight')
    assert(focused()===main.firstChild,'Right stays on search field')
    press('ArrowUp','ArrowRight','ArrowRight')
    assert(focused()===nav.lastChild,'Tabs stop at right edge')
    press('ArrowLeft','ArrowDown','ArrowDown','ArrowDown','Y')
    assert(focused().textContent.includes('Sintel')&&focused()===main.children[3],'Sort follows result ID '+[focused().textContent,activeResult,sort])
    press('Enter','ArrowRight')
    assert(focused().textContent==='Cancel','Sideways does not confirm')
    press('Escape','ArrowUp','ArrowUp','ArrowUp','Enter','ArrowRight')
    type('черновик')
    const savedKey=focused().textContent
    act('RB');await wait(50);act('LB')
    assert(page==='keys'&&draft==='черновик'&&focused().textContent===savedKey,'Draft and key restored '+JSON.stringify([page,draft,focused().textContent,savedKey,keyIndex]))
    press('Menu','Escape')
    assert(page==='keys'&&draft==='черновик','Exit cancelled')
    const realRequest=request
    let late,signal
    request=(op,data,s)=>new Promise(resolve=>{late=resolve;signal=s})
    press('Y','Escape')
    assert(signal.aborted&&!busy&&page==='keys'&&msg.textContent.includes(draft),'Cancel pending search')
    request=realRequest
    draft='big';act('Y');await wait(50)
    late([samples[1]]);await wait(20)
    assert(results[0]===samples[0]&&query==='big','Ignore stale search result')
    assert(!main.querySelector('.empty-search'),'Hide artwork for results')
    let sends=0
    request=async(op,data)=>{
     if(op==='queue')throw Error('Offline')
     if(op==='grab')sends++
     return realRequest(op,data)
    }
    press('Enter','ArrowDown','Enter');await wait(50)
    assert(page==='queue'&&msg.textContent.includes('Big Buck Bunny')&&msg.textContent.includes('retry'),'Send receipt survives failure')
    request=realRequest
    await refresh()
    assert(sends===1&&jobs.length===2&&focused()===nav.children[1],'Neutral focus after send')
    demo.reverse();await refresh()
    assert(focused()===nav.children[1]&&msg.textContent.includes('Big Buck Bunny'),'Poll keeps receipt and safe focus')
    act('ArrowDown')
    let finishPoll
    request=(op,data)=>op==='queue'?new Promise(resolve=>{finishPoll=resolve}):realRequest(op,data)
    const pollDone=refresh()
    press('Enter','ArrowDown','Enter')
    request=realRequest
    demo.reverse();finishPoll(await request('queue'));await pollDone;await wait(50)
    assert(jobs[0].status===4&&jobs[1].status===0&&focused().textContent.includes('Big Buck Bunny'),'Pause by hash during reordered poll')
    press('LB','ArrowUp','Enter','X','Escape')
    assert(query==='big'&&!editing&&draft===query,'Discard edits')
    act('Escape');assert(page==='exit','Exit screen')
    return 'PASS: --demo, sort focus, keyboard, drafts, cancellation, safe send, refresh, pause, resume, exit'
   })()`)
   if(child)throw Error('Connection helper still running')
   if(!demo&&JSON.parse(require('node:fs').readFileSync(credentials.preference,'utf8')).prowlarr!==defaults.prowlarr)
     throw Error('Cancelled connection was persisted')
   console.log(report)
   if(!demo)for(const width of [1280,1920,3840]){
    const height=width*9/16
    w.webContents.enableDeviceEmulation({screenPosition:'desktop',screenSize:{width,height},viewPosition:{x:0,y:0},viewSize:{width,height},deviceScaleFactor:1,scale:1})
    const metrics=await w.webContents.executeJavaScript(`(async()=>{
     function check(ok,label){if(!ok)throw Error(innerWidth+' '+label)}
     check(innerWidth===${width}&&innerHeight===${height},'viewport')
     start('live',true)
     const normal=parseFloat(getComputedStyle(msg).fontSize)
     check(normal/innerHeight>.024,'TV scale')
     for(const large of [false,true]){
      if(body.classList.contains('large')!==large)act('X')
      check((parseFloat(getComputedStyle(msg).fontSize)>normal)===large,'larger text')
      const badge=document.querySelector('#mode')
      check(badge.getBoundingClientRect().right<=innerWidth&&badge.getBoundingClientRect().left>nav.getBoundingClientRect().right,'service indicators fit')
      await settings()
      const inputs=[...main.querySelectorAll('input')]
      check(inputs.every((el,i)=>!i||el.getBoundingClientRect().top>=inputs[i-1].getBoundingClientRect().bottom),'vertical layout')
      const bounds=document.querySelector('#connection').getBoundingClientRect()
      check(Math.abs(bounds.left+bounds.right-innerWidth)<2&&bounds.width<innerWidth*.8,'centered settings')
      check(main.scrollHeight<=main.clientHeight+1,'settings fit '+large+' '+main.scrollHeight+'/'+main.clientHeight)
      act('Escape')
      query='';render('search',nav.children.length);act('Enter');type('W'.repeat(160))
      check(body.scrollWidth<=innerWidth&&msg.scrollHeight-msg.scrollTop<=msg.clientHeight+1,'draft caret')
      check(main.scrollWidth<=main.clientWidth&&main.scrollHeight<=main.clientHeight+1,'keyboard fits '+large+' '+main.scrollHeight+'/'+main.clientHeight)
      act('Escape')
      results=[{...samples[0],title:'W'.repeat(180)+'END'}]
      render('search',nav.children.length+1);act('Enter')
      check(main.scrollWidth<=main.clientWidth&&main.querySelector('h2').textContent.endsWith('END'),'wrapped title')
      check(document.activeElement.textContent==='Cancel','safe default')
      act('ArrowDown')
      check(document.activeElement.getBoundingClientRect().bottom<=main.getBoundingClientRect().bottom+1,'action visible')
      act('Escape')
      await openLibrary()
      const footer=document.querySelector('footer')
      const buttons=()=>[...footer.querySelectorAll('b')].map(el=>el.textContent).join(',')
      check(nav.children[2].textContent==='Organize'&&nav.children[2].getAttribute('aria-current')==='true','Active Organize tab')
      check(buttons()==='✚,A,B,Y,LB,Start'&&footer.textContent.includes('YRefresh'),'Connected Library hints')
      check(footer.scrollWidth<=footer.clientWidth+1&&footer.lastChild.getBoundingClientRect().top<footer.firstChild.getBoundingClientRect().bottom,'Library footer fits')
      const season=[...main.querySelectorAll('button')].find(el=>el.textContent.startsWith('Season'))
      season.click();act('ArrowDown');act('ArrowDown');act('Enter')
      check(buttons()==='✚,A,B,Y,Start'&&footer.textContent.includes('YReview'),'Metadata hints')
      await review()
      check(buttons()==='✚,A,B,Start','Confirmation hints')
      for(let i=0;i<11;i++)act('ArrowDown')
      act('Enter');act('ArrowDown')
      const action=document.activeElement
      check(action.textContent.startsWith('Move 12')&&action.textContent.includes('Removes originals'),'Move warning')
      const warning=action.querySelector('.details').getBoundingClientRect()
      check(warning.bottom<=main.getBoundingClientRect().bottom+1&&warning.top>=main.getBoundingClientRect().top-1,'Move warning visible')
      act('Escape');act('Escape');act('Escape')
      check(document.activeElement.textContent.startsWith('Season'),'Restore season')
      showSearch()
     }
     act('X')
     return 'PASS: '+innerWidth+'x'+innerHeight+' standard and large text, long titles and queries'
    })()`)
    console.log(metrics)
   }
   app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
 })
})
JS
timeout 45 ./couchkit-fetch --windowed --password-store=basic --disable-gpu
timeout 45 ./couchkit-fetch --windowed --password-store=basic --disable-gpu --demo
