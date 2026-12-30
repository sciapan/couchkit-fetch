const test = require('node:test')
const assert = require('node:assert/strict')
const valid = require('../desktop/requests.cjs')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const credentials = require('../desktop/credentials.cjs')

test('library requests accept only supported fields and actions', () => {
  const settings = {root:'~/Media',sources:[{path:'~/Videos',method:'Copy'}]}
  const save = {op:'library',action:'save',settings}
  assert.ok(valid(save))
  assert.ok(!valid({...save,extra:'unexpected'}))
  assert.ok(!valid({...save,action:'constructor'}))
  assert.ok(!valid({...save,settings:{...settings,root:'bad\0path'}}))
  assert.ok(!valid({op:'library',action:'commit',plan:{files:[]}}))
  assert.ok(!valid({op:'library',action:'kodiSetup'}))
  assert.ok(!valid({op:'connect',fields:{}}))
  assert.ok(!valid({op:'health',service:'unknown'}))
})

test('local service settings round-trip as JSON without keyring access', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'fetch-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const prefs = credentials(dir,{})
  assert.equal(await prefs.loadConnection(),null)
  const local = {prowlarr:'http://localhost:9696',transmission:'http://localhost:9091',
                 username:'',key:'',password:''}
  await prefs.saveConnection(local)
  assert.deepEqual(await prefs.loadConnection(),local)
  fs.writeFileSync(prefs.preference,'podman')
  await assert.rejects(prefs.loadConnection(),SyntaxError)
})

test('private storage and session fallback with a simulated keyring', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'fetch-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const storage = {
    isAsyncEncryptionAvailable:async()=>true,
    getSelectedStorageBackend:()=>'gnome_libsecret',
    encryptStringAsync:async value=>Buffer.from(value).reverse(),
    decryptStringAsync:async bytes=>({result:bytes.reverse().toString()})
  }
  const prefs = credentials(dir,storage)
  const connection = {key:'test-key',password:'test-password'}
  await prefs.saveConnection(connection)
  assert.deepEqual(await prefs.loadConnection(),connection)
  for(const file of fs.readdirSync(dir)){
    const name = path.join(dir,file)
    assert.equal(fs.statSync(name).mode & 0o777,0o600)
    assert.ok(!fs.readFileSync(name,'utf8').includes('test-'))
  }
  storage.getSelectedStorageBackend=()=>'basic_text'
  assert.match(await prefs.saveConnection({key:'temporary'}),/session only/)
  assert.deepEqual(await credentials(dir,storage).loadConnection(),connection)
})
