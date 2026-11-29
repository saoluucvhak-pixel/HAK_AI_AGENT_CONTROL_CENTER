import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createTestIssuer} from './helpers/hak-test-issuer.js';
import {createStore} from '../templates/hak-licensing/node/store.js';
import {createLicenseGate} from '../templates/hak-licensing/node/gate.js';
import {createAccountStore} from '../templates/hak-licensing/node/account-store.js';
import {createRecoveryFlow} from '../templates/hak-licensing/node/recovery.js';
import {createAccessControl,handleAccessRoute} from '../templates/hak-licensing/node/access.js';
import {fingerprintFrom} from '../templates/hak-licensing/node/machine-identity.js';
import {encode} from '../templates/hak-licensing/node/protocol.js';

const PRODUCT='com.hakgroup.test-app',MACHINE=fingerprintFrom('M-1','S-1');
const issuer=createTestIssuer();

function setup({clock={t:Date.now()},machine=MACHINE,product=PRODUCT,mode='account'}={}){
 const dir=mkdtempSync(join(tmpdir(),'hak-rec-'));
 const store=createStore({directory:dir,product,machine:MACHINE});
 const accounts=createAccountStore(store);
 const events=[],resets=[];
 const gate=createLicenseGate({issuer:{x:issuer.x},machine:MACHINE,product,store,now:()=>Math.floor(clock.t/1000)});
 const flow=createRecoveryFlow({issuer:{x:issuer.x},machine,product,store,accounts,now:()=>clock.t,audit:e=>events.push(e),onReset:()=>resets.push(1)});
 return {dir,store,accounts,gate,flow,events,resets,clock,mode};
}
// activate the app normally first (valid license + account mode)
async function ready(ctx){
 const {request}=ctx.gate.beginActivation();
 ctx.gate.complete({response:issuer.response(request),file:issuer.setup(request,{issuedAt:Math.floor(ctx.clock.t/1000)-60,expiresAt:Math.floor(ctx.clock.t/1000)+3600})});
 await ctx.accounts.chooseAccount('admin','mat-khau-cu-1');
 return ctx;
}
const run=async(ctx,{file,response,fileOpts={}}={})=>{
 const {request}=ctx.flow.start();
 ctx.flow.verifyResponse(response??issuer.response(request));
 return {request,imported:ctx.flow.importFile(file??issuer.setup(request,fileOpts))};
};
const reason=(fn,code)=>assert.throws(fn,e=>e.code===code,'expected code '+code);

test('recovery: correct path resets the password, keeps the account, replaces the license',async()=>{
 const c=await ready(setup());
 const {imported}=await run(c);
 const out=await c.flow.reset({token:imported.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'});
 assert.deepEqual(out,{done:true,user:'admin'});
 await c.accounts.verify('admin','mat-khau-moi-2');
 await assert.rejects(c.accounts.verify('admin','mat-khau-cu-1'),/Sai tên đăng nhập/);
 assert.equal(c.accounts.mode(),'account');
 assert.equal(c.gate.check().ok,true);              // new license verifies on the next launch
 assert.equal(c.resets.length,1);                     // sessions dropped
 const log=JSON.stringify(c.events);
 assert.equal(c.events[0].event,'AUTH_RESET_BY_LICENSE');assert.equal(c.events[0].request.length,8);
 assert.doesNotMatch(log,/mat-khau|HAK4\.|secret|token/i);
});
test('recovery token: single use, expires after 10 minutes, killed by a new session, needs verified state',async()=>{
 const c=await ready(setup());
 await assert.rejects(c.flow.reset({token:'x',newPassword:'12345678',confirm:'12345678'}),/Sai thứ tự/);
 const {imported}=await run(c);
 await c.flow.reset({token:imported.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'});
 await assert.rejects(c.flow.reset({token:imported.token,newPassword:'mat-khau-moi-3',confirm:'mat-khau-moi-3'}),/Sai thứ tự/);
 const c2=await ready(setup());const r2=await run(c2);
 c2.clock.t+=10*60*1000+1;
 await assert.rejects(c2.flow.reset({token:r2.imported.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'}),/hết hạn/);
 const c3=await ready(setup());const r3=await run(c3);
 c3.flow.start();                                          // new session invalidates the old token
 await assert.rejects(c3.flow.reset({token:r3.imported.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'}),/Sai thứ tự/);
 const c4=await ready(setup());const r4=await run(c4);
 await assert.rejects(c4.flow.reset({token:encode(Buffer.alloc(32)),newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'}),/không đúng/);
 await c4.accounts.verify('admin','mat-khau-cu-1');        // nothing changed
 assert.equal(r4.imported.expiresInMs,600000);
});
test('recovery: only with account mode on; weak or mismatched passwords refused without consuming the token',async()=>{
 const c=setup();await c.accounts.chooseDirect();
 assert.throws(()=>c.flow.start(),/tài khoản đăng nhập đang bật/);
 const d=await ready(setup());const {imported}=await run(d);
 await assert.rejects(d.flow.reset({token:imported.token,newPassword:'ngan',confirm:'ngan'}),/tối thiểu 8/);
 await assert.rejects(d.flow.reset({token:imported.token,newPassword:'mat-khau-moi-2',confirm:'khac-nhau-123'}),/không giống/);
 await d.flow.reset({token:imported.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'});
});
test('recovery unlocks a locked account and keeps the current license when a step fails',async()=>{
 const c=await ready(setup());
 for(let i=0;i<5;i++)await assert.rejects(c.accounts.verify('admin','sai-'+i));
 await assert.rejects(c.accounts.verify('admin','mat-khau-cu-1'),/nhiều lần/);
 const before=JSON.stringify(c.store.readLicense());
 const {request}=c.flow.start();
 assert.throws(()=>c.flow.verifyResponse('ABC'),/HAKA4/);
 assert.throws(()=>c.flow.importFile(issuer.setup(request)),/Sai thứ tự/);
 assert.equal(JSON.stringify(c.store.readLicense()),before);   // failed step: license untouched
 c.flow.verifyResponse(issuer.response(request));
 const imp=c.flow.importFile(issuer.setup(request));
 assert.equal(JSON.stringify(c.store.readLicense()),before);   // verified but not yet reset: still the old license
 await c.flow.reset({token:imp.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'});
 await c.accounts.verify('admin','mat-khau-moi-2');
 assert.notEqual(JSON.stringify(c.store.readLicense()),before);
});
test('recovery rejections carry the exact reason',async()=>{
 const rogue=createTestIssuer(),now=Math.floor(Date.now()/1000);
 let c=await ready(setup());let {request}=c.flow.start();
 reason(()=>c.flow.verifyResponse(rogue.response(request)),'signature');                   // other key
 c=await ready(setup());request=c.flow.start().request;c.flow.start();
 reason(()=>c.flow.verifyResponse(issuer.response(request)),'signature');                  // response of another request
 c=await ready(setup());const old=c.flow.start().request;const fresh=c.flow.start().request;
 c.flow.verifyResponse(issuer.response(fresh));
 reason(()=>c.flow.importFile(issuer.setup(old)),'request');                               // file of an old request
 let current=MACHINE;
 c=await ready(setup({machine:()=>current}));request=c.flow.start().request;
 c.flow.verifyResponse(issuer.response(request));current=fingerprintFrom('OTHER','X');       // request made on another device
 reason(()=>c.flow.importFile(issuer.setup(request)),'device');
 current=MACHINE;
 c=await ready(setup());request=c.flow.start().request;c.flow.verifyResponse(issuer.response(request));
 reason(()=>c.flow.importFile(issuer.setup(request,{issuedAt:now-100,expiresAt:now-10})),'expired');
 c=await ready(setup());request=c.flow.start().request;c.flow.verifyResponse(issuer.response(request));
 reason(()=>c.flow.importFile(issuer.setup(request,{issuedAt:now+500,expiresAt:now+900})),'expired');
 c=await ready(setup());request=c.flow.start().request;c.flow.verifyResponse(issuer.response(request));
 const tampered=JSON.parse(issuer.setup(request));tampered.body=tampered.body.slice(0,-4)+(tampered.body.endsWith('AAAA')?'BBBB':'AAAA');
 reason(()=>c.flow.importFile(Buffer.from(JSON.stringify(tampered))),'signature');         // file modified
 reason(()=>c.flow.importFile(Buffer.alloc(32769,1)),'invalid');                           // > 32 KB
 assert.throws(()=>c.flow.importFile(issuer.setup(request,{config:[]})),/cấu hình|Cấu hình/i); // payload must be an object
 const bad=JSON.parse(issuer.setup(request));bad.signature='AA==';
 reason(()=>c.flow.importFile(Buffer.from(JSON.stringify(bad))),'invalid');                // non-canonical Base64URL
 const t2=JSON.parse(issuer.setup(request));t2.body=t2.body+'=';
 reason(()=>c.flow.importFile(Buffer.from(JSON.stringify(t2))),'signature');       // padded body no longer matches the signed text
});
test('recovery over HTTP: separate from the app API, same-origin only, steps enforced',async()=>{
 const c=await ready(setup());
 process.env.HAK_LICENSE_WEB_DIR=new URL('../templates/hak-licensing/node/web',import.meta.url).pathname;
 const access=createAccessControl(c.accounts,{recovery:c.flow,now:()=>c.clock.t});
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://x').pathname;
  if(await handleAccessRoute(req,res,path,{access,origin:'http://127.0.0.1:'+server.address().port}))return;
  res.writeHead(200);res.end('WORK');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port,H={origin:base,'content-type':'application/json'};
 const post=(p,b,h=H)=>fetch(base+p,{method:'POST',headers:h,body:JSON.stringify(b||{})});
 try{
  assert.equal((await post('/api/account/recover/start',{},{'content-type':'application/json'})).status,403);   // no origin
  assert.equal((await fetch(base+'/api/work')).status,423);                                                    // business API stays locked
  assert.equal((await post('/api/account/recover/file',{file:''})).status,422);                                // before response
  const {request}=await (await post('/api/account/recover/start')).json();
  assert.equal((await post('/api/account/recover/file',{file:issuer.setup(request).toString('base64')})).status,422);
  assert.equal((await post('/api/account/recover/response',{response:issuer.response(request)})).status,200);
  const imp=await (await post('/api/account/recover/file',{file:issuer.setup(request).toString('base64')})).json();
  assert.equal((await post('/api/account/recover/reset',{token:imp.token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'})).status,200);
  assert.equal((await post('/api/account/login',{username:'admin',password:'mat-khau-cu-1'})).status,422);
  assert.equal((await post('/api/account/login',{username:'admin',password:'mat-khau-moi-2'})).status,200);
 }finally{await new Promise(r=>server.close(r));}
});
test('business code cannot reset a password directly',async()=>{
 const c=await ready(setup());
 await assert.rejects(c.accounts.resetByRecovery('mat-khau-moi-2',Symbol('forged')),/Không được đặt lại/);
 await c.accounts.verify('admin','mat-khau-cu-1');
});
