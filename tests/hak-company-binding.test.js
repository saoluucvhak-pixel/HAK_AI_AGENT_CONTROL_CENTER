import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createTestIssuer,TEST_COMPANY} from './helpers/hak-test-issuer.js';
import {createStore} from '../templates/hak-licensing/node/store.js';
import {createLicenseGate} from '../templates/hak-licensing/node/gate.js';
import {createAccountStore} from '../templates/hak-licensing/node/account-store.js';
import {createRecoveryFlow} from '../templates/hak-licensing/node/recovery.js';
import {createLicenseGuard,handleLicenseRoute} from '../templates/hak-licensing/node/http.js';
import {companyFromConfig,normalizeMst} from '../templates/hak-licensing/node/company.js';
import {fingerprintFrom} from '../templates/hak-licensing/node/machine-identity.js';

const PRODUCT='com.hakgroup.test-app',MACHINE=fingerprintFrom('M-1','S-1');
const issuer=createTestIssuer();
const A=TEST_COMPANY;                                                         // company A
const B={TenCty:'Công ty Khác',MST:'0312345678',DiaChi:'2 Đường Khác'};         // company B
const A2={...A,TenCty:'Công ty Thử Nghiệm (đổi tên)',DiaChi:'9 Địa chỉ mới'};   // same MST, changed information

function machine({requireCompany=true,dataCompany=null}={}){
 const store=createStore({directory:mkdtempSync(join(tmpdir(),'hak-co-')),product:PRODUCT,machine:MACHINE});
 const gate=createLicenseGate({issuer:{x:issuer.x,qa:true},machine:MACHINE,product:PRODUCT,store,requireCompany,dataCompany});
 return {store,gate};
}
// One full request -> response -> file round trip; the company in the file is whatever the issuer put in capphep.
const install=(gate,config,mode)=>{
 const {request}=gate.beginActivation();
 return gate.complete({mode,response:issuer.response(request),file:issuer.setup(request,{config})});
};
const code=c=>e=>e.code===c;

test('MST is normalised and validated; the company comes only from the license payload',()=>{
 assert.equal(normalizeMst(' 0100 109.106 '),'0100109106');
 assert.equal(normalizeMst('0100109106-001'),'0100109106-001');
 for(const bad of ['123','abcdefghij','0100109106-1','01001091061'])assert.throws(()=>normalizeMst(bad),code('company'));
 assert.equal(companyFromConfig({TenCty:'X',MST:'0100.109.106'}).MST,'0100109106');
 assert.throws(()=>companyFromConfig({}),code('company-missing'));
 assert.throws(()=>companyFromConfig({MST:'0100109106'}),code('company'));          // no name
 assert.equal(companyFromConfig({},{required:false}),null);                         // activation-only apps
 assert.throws(()=>companyFromConfig({TenCty:'X',MST:'0100109106',bad:{}}),code('company'));
});
test('new install: company information in the app is exactly the license; the app cannot edit it',()=>{
 const m=machine();
 assert.equal(m.gate.check().ok,false);
 const out=install(m.gate,A,'new');
 assert.deepEqual(out.company,{TenCty:A.TenCty,MST:A.MST});
 assert.equal(m.gate.check().ok,true);
 assert.deepEqual({...m.gate.company()},{...A,MST:'0100109106'});
 assert.equal(m.store.readCompany().MST,A.MST);
 assert.equal(m.gate.status().company.TenCty,A.TenCty);
});
test('an install mode is mandatory and a refused install changes nothing',()=>{
 const m=machine();
 assert.throws(()=>install(m.gate,A,undefined),code('install-mode'));
 assert.throws(()=>install(m.gate,A,'abc'),code('install-mode'));
 assert.equal(m.gate.check().ok,false);assert.equal(m.store.readCompany(),null);assert.equal(m.store.readLicense(),null);
});
test('a license of another company cannot be installed over this company\'s data (new or update)',()=>{
 const m=machine();install(m.gate,A,'new');
 const before=JSON.stringify(m.store.readLicense());
 let err;
 try{install(m.gate,B,'new');}catch(e){err=e;}
 assert.equal(err.code,'company-conflict');
 assert.match(err.message,/0312345678/);assert.match(err.message,/0100109106/);assert.match(err.message,/Cập nhật thay đổi/);
 try{install(m.gate,B,'update');}catch(e){err=e;}
 assert.equal(err.code,'company-mismatch');
 assert.match(err.message,/giấy phép của "Công ty Khác" \(MST 0312345678\)/);assert.match(err.message,/cấp phép lại/);
 assert.equal(JSON.stringify(m.store.readLicense()),before);assert.equal(m.store.readCompany().MST,A.MST);
 assert.equal(m.gate.check().ok,true);                    // the working license is untouched
});
test('update: same tax code, changed company information needs a new request and file, and replaces the information',()=>{
 const m=machine();install(m.gate,A,'new');
 const boundAt=m.store.readCompany().boundAt;
 install(m.gate,A2,'update');
 assert.equal(m.gate.company().TenCty,A2.TenCty);assert.equal(m.gate.company().DiaChi,A2.DiaChi);
 const bound=m.store.readCompany();
 assert.equal(bound.TenCty,A2.TenCty);assert.equal(bound.boundAt,boundAt);assert.ok(bound.updatedAt);
 // reinstalling "new" with the same company is allowed
 install(m.gate,A,'new');assert.equal(m.gate.company().TenCty,A.TenCty);
});
test('update needs existing company data on the machine',()=>{
 const m=machine();
 assert.throws(()=>install(m.gate,A,'update'),code('company-unbound'));
 assert.equal(m.gate.check().ok,false);
});
test('every launch compares the license company with the data on the machine and with the app data',()=>{
 let appData=null;
 const m=machine({dataCompany:()=>appData});
 install(m.gate,A,'new');
 assert.equal(m.gate.check().ok,true);
 appData={MST:'0100.109.106',TenCty:A.TenCty};                      // same company, different formatting
 assert.equal(m.gate.check().ok,true);
 appData={MST:'0312345678',TenCty:'Công ty Khác'};                   // the app data belongs to another company
 let c=m.gate.check();
 assert.equal(c.ok,false);assert.equal(c.code,'company-mismatch');
 assert.match(c.reason,/dữ liệu của ứng dụng/);assert.match(c.reason,/0312345678/);assert.match(c.reason,/0100109106/);
 appData=null;
 m.store.saveCompany({TenCty:'Công ty Khác',MST:'0312345678'});       // machine binding swapped
 c=m.gate.check();assert.equal(c.ok,false);assert.equal(c.code,'company-mismatch');assert.match(c.reason,/dữ liệu công ty đã gắn trên máy/);
 m.store.clearCompany();                                              // binding removed
 c=m.gate.check();assert.equal(c.ok,false);assert.equal(c.code,'company-unbound');assert.match(c.reason,/Cài mới/);
});
test('license without company: refused by default, accepted for activation-only apps',()=>{
 const m=machine();
 assert.throws(()=>install(m.gate,{},'new'),code('company-missing'));
 const o=machine({requireCompany:false});
 install(o.gate,{},undefined);assert.equal(o.gate.check().ok,true);assert.equal(o.gate.company(),null);assert.equal(o.store.readCompany(),null);
});
test('password recovery also compares the tax code of the license file with the data on the machine',async()=>{
 let appData=null;
 const m=machine({dataCompany:()=>appData});
 install(m.gate,A,'new');
 const accounts=createAccountStore(m.store);await accounts.chooseAccount('admin','mat-khau-cu-1');
 const flow=()=>createRecoveryFlow({issuer:{x:issuer.x},machine:MACHINE,product:PRODUCT,store:m.store,accounts,dataCompany:()=>appData});
 const run=(f,config)=>{const {request}=f.start();f.verifyResponse(issuer.response(request));return f.importFile(issuer.setup(request,{config}));};
 // license of another company
 let f=flow(),err;
 try{run(f,B);}catch(e){err=e;}
 assert.equal(err.code,'company-mismatch');assert.match(err.message,/Không phục hồi được mật khẩu/);assert.match(err.message,/0312345678/);
 await accounts.verify('admin','mat-khau-cu-1');                         // nothing changed
 // the app data belongs to another company
 appData={MST:'0312345678'};f=flow();
 assert.throws(()=>run(f,A),code('company-mismatch'));appData=null;
 // no company bound on this machine
 m.store.clearCompany();f=flow();assert.throws(()=>run(f,A),code('company-unbound'));
 m.store.saveCompany({...A,boundAt:'x'});
 // the right company, with changed information (same MST) is accepted
 f=flow();const {token}=run(f,A2);
 await f.reset({user:'admin',token:token.toString?token:token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'});
 await accounts.verify('admin','mat-khau-moi-2');
 assert.equal(m.store.readCompany().MST,A.MST);                        // recovery never changes the bound company
});
test('real HTTP: the activation API needs the mode and shows the reason when the company does not match',async()=>{
 process.env.HAK_LICENSE_WEB_DIR=new URL('../templates/hak-licensing/node/web',import.meta.url).pathname;
 const m=machine();install(m.gate,A,'new');
 const guard=createLicenseGuard(m.gate,{enforce:true});
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://x').pathname;
  if(await handleLicenseRoute(req,res,path,{gate:m.gate,guard,origin:'http://127.0.0.1:'+server.address().port}))return;
  res.writeHead(200);res.end('WORK');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port,H={origin:base,'content-type':'application/json'};
 try{
  assert.equal(await (await fetch(base+'/api/work')).text(),'WORK');
  m.store.saveCompany({TenCty:'Công ty Khác',MST:'0312345678'});         // data on the machine is now another company's
  guard.invalidate();
  assert.equal((await fetch(base+'/api/work')).status,423);
  const st=await (await fetch(base+'/api/license/status')).json();
  assert.equal(st.activated,false);assert.equal(st.code,'company-mismatch');assert.match(st.reason,/không khớp/);
  assert.deepEqual(st.boundCompany,{TenCty:'Công ty Khác',MST:'0312345678'});assert.equal(st.requireCompany,true);
  const {request}=await (await fetch(base+'/api/license/request',{method:'POST',headers:H})).json();
  const body=file=>JSON.stringify({response:issuer.response(request),file:file.toString('base64')});
  const noMode=await fetch(base+'/api/license/activate',{method:'POST',headers:H,body:body(issuer.setup(request,{config:B}))});
  assert.equal(noMode.status,422);assert.match((await noMode.json()).error,/Cài mới/);
  const update=await fetch(base+'/api/license/activate',{method:'POST',headers:H,body:JSON.stringify({mode:'update',response:issuer.response(request),file:issuer.setup(request,{config:A}).toString('base64')})});
  assert.equal(update.status,422);assert.match((await update.json()).error,/không khớp/);       // license A vs binding B
  const ok=await fetch(base+'/api/license/activate',{method:'POST',headers:H,body:JSON.stringify({mode:'update',response:issuer.response(request),file:issuer.setup(request,{config:B}).toString('base64')})});
  assert.equal(ok.status,200);
  assert.equal(await (await fetch(base+'/api/work')).text(),'WORK');
  const bad=await fetch(base+'/api/license/activate',{method:'POST',headers:H,body:'{not json'});
  assert.equal(bad.status,422);                                                                      // malformed JSON is a client error
 }finally{await new Promise(r=>server.close(r));}
});

// ---- Review findings: Host check (DNS rebinding) and malformed JSON are client errors ----
import {request as httpRequest} from 'node:http';
import {createAccessControl,handleAccessRoute} from '../templates/hak-licensing/node/access.js';
test('license and account routes only answer to the expected local Host; malformed JSON is a 4xx',async()=>{
 process.env.HAK_LICENSE_WEB_DIR=new URL('../templates/hak-licensing/node/web',import.meta.url).pathname;
 const m=machine();install(m.gate,A,'new');
 const accounts=createAccountStore(m.store);await accounts.chooseAccount('admin','mat-khau-cu-1');
 const access=createAccessControl(accounts),guard=createLicenseGuard(m.gate,{enforce:true});
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://x').pathname,origin='http://127.0.0.1:'+server.address().port;
  if(await handleLicenseRoute(req,res,path,{gate:m.gate,guard,origin}))return;
  if(await handleAccessRoute(req,res,path,{access,origin}))return;
  res.writeHead(200);res.end('WORK');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const port=server.address().port,origin='http://127.0.0.1:'+port;
 const raw=(path,{method='GET',headers={},body}={})=>new Promise(r=>{const q=httpRequest({host:'127.0.0.1',port,path,method,headers},res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>r(res.statusCode));});if(body)q.write(body);q.end();});
 try{
  for(const path of ['/api/license/status','/api/account/status'])
   assert.equal(await raw(path,{headers:{host:'evil.example.com'}}),403,path);
  assert.equal(await raw('/api/license/status',{headers:{host:'127.0.0.1:'+port}}),200);
  assert.equal(await raw('/api/account/status',{headers:{host:'127.0.0.1:'+port}}),200);
  assert.equal(await raw('/api/account/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:'{not json'}),422);
  assert.equal(await raw('/api/license/activate',{method:'POST',headers:{origin,'content-type':'application/json'},body:'{not json'}),422);
 }finally{await new Promise(r=>server.close(r));}
});
