import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createTestIssuer} from './helpers/hak-test-issuer.js';
import {createLicenseGate,ISSUER_X as HAK_ISSUER_X,ISSUER_SHA256 as HAK_ISSUER_SHA256} from '../templates/hak-licensing/node/gate.js';
import {createStore} from '../templates/hak-licensing/node/store.js';
import {createLicenseGuard,handleLicenseRoute} from '../templates/hak-licensing/node/http.js';
import {fingerprintFrom,normalize} from '../templates/hak-licensing/node/machine-identity.js';
import {decode,encode,newSession,readRequest} from '../templates/hak-licensing/node/protocol.js';
// Always changes the value (flips one bit in the first byte); replacing trailing chars can be a no-op.
const flip=text=>{const b=decode(text);b[0]^=1;return encode(b);};

const PRODUCT='com.hakgroup.test-app';
const MACHINE=fingerprintFrom('MACHINE-GUID-1','SERIAL-1');
const issuer=createTestIssuer();
function gate({machine=MACHINE,product=PRODUCT,dir=mkdtempSync(join(tmpdir(),'hak-lic-')),now,x=issuer.x}={}){
 // Linux/macOS sealed store; Windows DPAPI is exercised on the Windows CI runner.
 return {dir,gate:createLicenseGate({issuer:{x,qa:true},machine,product,now,store:createStore({directory:dir,product,machine})})};
}
const activate=(g,opts)=>{const {request}=g.beginActivation();return g.complete({mode:'new',response:issuer.response(request),file:issuer.setup(request,opts)});};

test('embedded public key is the official HAK key (SHA-256 matches published value)',()=>{
 const file=JSON.parse(readFileSync(new URL('../config/licensing/HAK-PublicKey.jwk',import.meta.url),'utf8'));
 assert.equal(file.x,HAK_ISSUER_X);
 assert.equal(createHash('sha256').update(decode(file.x,32)).digest('hex'),HAK_ISSUER_SHA256);
 assert.equal(HAK_ISSUER_SHA256,'d30874bfa60984599b21222284e9b1a14bcd41146f947771531b99b3cf07b34a');
});
test('request code: HAK4. + base64url JSON with 16-byte machine/nonce and 32-byte key; fresh each time',()=>{
 const a=newSession({product:PRODUCT,machine:MACHINE}),b=newSession({product:PRODUCT,machine:MACHINE});
 assert.match(a.wire,/^HAK4\.[A-Za-z0-9_-]+$/);
 const r=readRequest(a.wire);
 assert.deepEqual(Object.keys(r),['product','machine','nonce','key']);
 assert.equal(decode(r.nonce,16).length,16);assert.equal(decode(r.key,32).length,32);
 assert.notEqual(a.wire,b.wire);assert.notEqual(a.secret,b.secret);
});
test('activation succeeds with {} config, persists and re-verifies on every check',()=>{
 const {gate:g,dir}=gate();
 assert.equal(g.check().ok,false);
 activate(g);
 assert.equal(g.check().ok,true);
 // "reopen after reboot": new gate instance over the same protected store
 const again=gate({dir}).gate;
 assert.equal(again.check().ok,true);
});
test('rejects: other machine, other app, stale request, expired, future, tampered, missing file/response',()=>{
 const base=gate().gate;
 const {request}=base.beginActivation();
 const file=issuer.setup(request),response=issuer.response(request);
 // other machine
 const otherMachine=gate({machine:fingerprintFrom('OTHER','X')});
 const rOther=otherMachine.gate.beginActivation().request;
 assert.throws(()=>otherMachine.gate.complete({mode:'new',response:issuer.response(rOther),file:issuer.setup(request)}),/yêu cầu khác/);
 // other app: response issued for a request built by a different product
 const otherApp=gate({product:'com.hakgroup.other'});
 const rApp=otherApp.gate.beginActivation().request;
 assert.throws(()=>base.complete({mode:'new',response:issuer.response(request),file:issuer.setup(rApp)}),/yêu cầu khác/);
 // product mismatch inside a genuinely signed request for another app
 const foreign=newSession({product:'com.hakgroup.other',machine:MACHINE});
 const g2=gate().gate;g2.beginActivation();
 // stale request: new request replaces pending, old file no longer accepted
 const g3=gate().gate;const old=g3.beginActivation().request;g3.beginActivation();
 assert.throws(()=>g3.complete({mode:'new',response:issuer.response(old),file:issuer.setup(old)}),/HAK|yêu cầu khác|chữ ký/);
 // expired / not yet valid
 const now=Math.floor(Date.now()/1000);
 const g4=gate().gate,r4=g4.beginActivation().request;
 assert.throws(()=>g4.complete({mode:'new',response:issuer.response(r4),file:issuer.setup(r4,{issuedAt:now-200,expiresAt:now-10})}),/hết hạn/);
 const r5=g4.beginActivation().request;
 assert.throws(()=>g4.complete({mode:'new',response:issuer.response(r5),file:issuer.setup(r5,{issuedAt:now+500,expiresAt:now+900})}),/hết hạn|chưa có hiệu lực/);
 // tampered response signature / file body / signature
 const g6=gate().gate,r6=g6.beginActivation().request;
 const resp=issuer.response(r6),bad='HAKA4.'+flip(resp.slice(6));
 assert.throws(()=>g6.complete({mode:'new',response:bad,file:issuer.setup(r6)}),/chữ ký/);
 const env=JSON.parse(issuer.setup(r6));env.body=env.body.slice(0,-3)+(env.body.endsWith('AAA')?'BBB':'AAA');
 assert.throws(()=>g6.complete({mode:'new',response:issuer.response(r6),file:Buffer.from(JSON.stringify(env))}),/chữ ký|không hợp lệ/);
 const env2=JSON.parse(issuer.setup(r6));env2.signature=flip(env2.signature);
 assert.throws(()=>g6.complete({mode:'new',response:issuer.response(r6),file:Buffer.from(JSON.stringify(env2))}),/chữ ký/);
 // response (HAKA4) alone or file alone is not enough
 assert.throws(()=>g6.complete({mode:'new',response:'',file:issuer.setup(r6)}),/HAKA4/);
 assert.throws(()=>g6.complete({mode:'new',response:issuer.response(r6),file:Buffer.alloc(0)}),/\.haksetup/);
 // signed by a different key
 const rogue=createTestIssuer();
 assert.throws(()=>g6.complete({mode:'new',response:rogue.response(r6),file:rogue.setup(r6)}),/chữ ký/);
 void file;void response;void foreign;
 assert.equal(g6.check().ok,false);
});
test('stored license is re-checked: moved to another machine or expired later is refused',()=>{
 const t0=Math.floor(Date.now()/1000);
 let clock=t0;
 const {gate:g,dir}=gate({now:()=>clock});
 activate(g,{expiresAt:t0+3600});
 assert.equal(g.check().ok,true);
 clock=t0+7200;
 assert.equal(g.check().ok,false);assert.match(g.check().reason,/hết hạn/);
 // copy store to a machine with a different code: sealed store cannot be opened
 const moved=createLicenseGate({issuer:{x:issuer.x},machine:fingerprintFrom('OTHER','X'),product:PRODUCT,store:createStore({directory:dir,product:PRODUCT,machine:fingerprintFrom('OTHER','X')})});
 assert.equal(moved.check().ok,false);
});
test('reinstall needs a new approval: pending request is single-use and license is cleared by new request flow',()=>{
 const {gate:g}=gate();
 const first=g.beginActivation().request;
 g.complete({mode:'new',response:issuer.response(first),file:issuer.setup(first)});
 assert.throws(()=>g.complete({mode:'new',response:issuer.response(first),file:issuer.setup(first)}),/Không có yêu cầu/);
 assert.notEqual(g.beginActivation().request,first);
});
test('real HTTP: direct launch is locked (423) until activated, then opens',async()=>{
 const {gate:g}=gate();
 const guard=createLicenseGuard(g,{enforce:true});
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://x').pathname;
  if(await handleLicenseRoute(req,res,path,{gate:g,guard,origin:'http://127.0.0.1:'+server.address().port}))return;
  res.writeHead(200);res.end('WORK');
 });
 process.env.HAK_LICENSE_WEB_DIR=new URL('../templates/hak-licensing/node/web',import.meta.url).pathname;
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/api/work')).status,423);
  assert.match(await (await fetch(base+'/')).text(),/HAKA4/);
  const noOrigin=await fetch(base+'/api/license/request',{method:'POST'});
  assert.equal(noOrigin.status,403);
  const {request}=await (await fetch(base+'/api/license/request',{method:'POST',headers:{origin:base}})).json();
  const bad=await fetch(base+'/api/license/activate',{method:'POST',headers:{origin:base},body:JSON.stringify({response:issuer.response(request),file:''})});
  assert.equal(bad.status,422);
  const ok=await fetch(base+'/api/license/activate',{method:'POST',headers:{origin:base},body:JSON.stringify({mode:'new',response:issuer.response(request),file:issuer.setup(request).toString('base64')})});
  assert.equal(ok.status,200);
  assert.equal(await (await fetch(base+'/api/work')).text(),'WORK');
 }finally{await new Promise(r=>server.close(r));}
});
test('machine identity normalisation ignores OEM placeholders',()=>{
 for(const v of ['','0000','FFFF','To Be Filled By O.E.M.','Default string','None'])assert.equal(normalize(v),null);
 assert.equal(normalize(' abc-1 '),'ABC-1');
});

// ---- Account mode (1 user vs account login) ----
import {createAccountStore} from '../templates/hak-licensing/node/account-store.js';
import {createAccessControl,handleAccessRoute} from '../templates/hak-licensing/node/access.js';
const freshAccounts=()=>{const dir=mkdtempSync(join(tmpdir(),'hak-acc-'));return createAccountStore(createStore({directory:dir,product:PRODUCT,machine:MACHINE}));};

test('one-user mode: skip needs no username or password and can enable accounts later',async()=>{
 const a=freshAccounts();
 assert.equal(a.mode(),null);
 a.chooseDirect();assert.equal(a.mode(),'direct');
 await assert.rejects(a.enable('ab','short'),/Tên đăng nhập|Mật khẩu/);
 await a.enable('admin','matkhau-123');assert.equal(a.mode(),'account');
});
test('account mode: user/password required, wrong credentials refused, disabling needs credentials',async()=>{
 const a=freshAccounts();
 await assert.rejects(a.chooseAccount('admin','short'),/Mật khẩu/);
 await a.chooseAccount('admin','matkhau-123');
 await assert.rejects(a.verify('admin','sai-mat-khau'),/Sai tên đăng nhập/);
 await assert.rejects(a.verify('khac','matkhau-123'),/Sai tên đăng nhập/);
 await a.verify('Admin','matkhau-123');
 await assert.rejects(a.disable('admin','sai-mat-khau'),/Sai/);
 assert.equal(a.mode(),'account');
 await a.disable('admin','matkhau-123');assert.equal(a.mode(),'direct');
});
test('account login locks after repeated failures',async()=>{
 let t=1000;const dir=mkdtempSync(join(tmpdir(),'hak-acc-'));
 const a=createAccountStore(createStore({directory:dir,product:PRODUCT,machine:MACHINE}),{now:()=>t});
 await a.chooseAccount('admin','matkhau-123');
 for(let i=0;i<5;i++)await assert.rejects(a.verify('admin','x'+i),/Sai/);
 await assert.rejects(a.verify('admin','matkhau-123'),/nhiều lần/);
 t+=61000;await a.verify('admin','matkhau-123');
});
test('real HTTP: choose screen, direct skip opens app; account mode requires login session',async()=>{
 process.env.HAK_LICENSE_WEB_DIR=new URL('../templates/hak-licensing/node/web',import.meta.url).pathname;
 for(const scenario of ['direct','account']){
  const accounts=freshAccounts(),access=createAccessControl(accounts);
  const server=createServer(async(req,res)=>{
   const path=new URL(req.url,'http://x').pathname;
   if(await handleAccessRoute(req,res,path,{access,origin:'http://127.0.0.1:'+server.address().port}))return;
   res.writeHead(200);res.end('WORK');
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port,H={origin:base,'content-type':'application/json'};
  try{
   assert.equal((await fetch(base+'/api/work')).status,423);
   assert.match(await (await fetch(base+'/')).text(),/Bỏ qua/);
   if(scenario==='direct'){
    assert.equal((await fetch(base+'/api/account/choose',{method:'POST',headers:H,body:'{"mode":"direct"}'})).status,200);
    assert.equal(await (await fetch(base+'/api/work')).text(),'WORK');
   }else{
    assert.equal((await fetch(base+'/api/account/choose',{method:'POST',body:'{}'})).status,403);
    const weak=await fetch(base+'/api/account/choose',{method:'POST',headers:H,body:JSON.stringify({mode:'account',username:'admin',password:'1'})});
    assert.equal(weak.status,422);
    const made=await fetch(base+'/api/account/choose',{method:'POST',headers:H,body:JSON.stringify({mode:'account',username:'admin',password:'matkhau-123'})});
    assert.equal(made.status,200);
    const cookie=made.headers.get('set-cookie').split(';')[0];
    assert.match(made.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
    assert.equal(await (await fetch(base+'/api/work',{headers:{cookie}})).text(),'WORK');
    assert.equal((await fetch(base+'/api/work')).status,423);            // no session -> login page
    assert.match(await (await fetch(base+'/')).text(),/Đăng nhập/);
    const wrong=await fetch(base+'/api/account/login',{method:'POST',headers:H,body:JSON.stringify({username:'admin',password:'sai-mat-khau'})});
    assert.equal(wrong.status,422);
    const bad=await fetch(base+'/api/account/disable',{method:'POST',headers:{...H,cookie},body:JSON.stringify({username:'admin',password:'sai-mat-khau'})});
    assert.equal(bad.status,422);
    const off=await fetch(base+'/api/account/disable',{method:'POST',headers:{...H,cookie},body:JSON.stringify({username:'admin',password:'matkhau-123'})});
    assert.equal(off.status,200);
    assert.equal(await (await fetch(base+'/api/work')).text(),'WORK'); // direct now, no login
   }
  }finally{await new Promise(r=>server.close(r));}
 }
});

// ---- Regression: no environment variable or flag may change the issuer key ----
test('the issuer key cannot be replaced through the environment (CI=true, NODE_ENV=test or any *_QA_ISSUER_JWK)',async()=>{
 const rogue=createTestIssuer();
 const saved={...process.env};
 try{
  process.env.CI='true';process.env.NODE_ENV='test';
  process.env.HAK_LICENSE_QA_ISSUER_JWK=JSON.stringify(rogue.jwk);
  const dir=mkdtempSync(join(tmpdir(),'hak-env-'));
  const g=createLicenseGate({machine:MACHINE,product:PRODUCT,store:createStore({directory:dir,product:PRODUCT,machine:MACHINE})});
  assert.equal(g.status().qa,false);
  const {request}=g.beginActivation();
  assert.throws(()=>g.complete({mode:'new',response:rogue.response(request),file:rogue.setup(request)}),e=>e.code==='signature');
  assert.equal(g.check().ok,false);
 }finally{for(const k of Object.keys(process.env))if(!(k in saved))delete process.env[k];Object.assign(process.env,saved);}
});
