import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {deriveBrand,renderStandalone,writeStandalone} from '../src/standalone-licensing.js';

const OPTIONS={displayName:'Acme Kho',productId:'com.acme.kho'};

// Runs the issuer HTML's own <script> with the platform WebCrypto and a minimal DOM.
function loadIssuer(html){
 const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 const els=new Map(),downloads=[];
 const DEF={coName:'Công ty Acme',coMst:'0100109106'};
 const el=id=>{if(!els.has(id))els.set(id,{id,value:DEF[id]||'',textContent:'',files:[],onclick:null});return els.get(id);};
 const sandbox={document:{getElementById:el,createElement:()=>({click(){downloads.push({name:this.download});}})},
  crypto:globalThis.crypto,TextEncoder,TextDecoder,atob,btoa,URL:{createObjectURL:()=>'blob:x',revokeObjectURL(){}},Blob:class{},setTimeout,JSON,Date,Math,Number,Promise,Uint8Array,Error,String};
 vm.runInNewContext(script,sandbox);
 return {el,downloads};
}

test('rejects HAK namespace and malformed product ids',()=>{
 assert.throws(()=>deriveBrand({displayName:'X',productId:'com.hakgroup.x'}),/HAK/);
 assert.throws(()=>deriveBrand({displayName:'X',productId:'acme.kho'}),/com\./);
 assert.throws(()=>deriveBrand({displayName:'HAK Kho',productId:'com.acme.kho'}),/HAK/);
});
test('generated licensing shares nothing with HAK',async()=>{
 const {brand,files}=await renderStandalone(OPTIONS);
 for(const [path,text] of Object.entries(files))assert.doesNotMatch(text,/hak/i,path);
 assert.equal(brand.requestPrefix,'ACME1.');assert.equal(brand.fileExt,'.acmesetup');
 assert.ok(files['tools/acme-license-issuer.html']);
 assert.doesNotMatch(files['src/licensing/brand.js'],/aS9Vy_|d30874bf/);
});
test('own issuer HTML issues a license the generated app accepts; HAK or foreign products are refused',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'standalone-'));
 await writeStandalone(dir,OPTIONS);
 writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 const html=readFileSync(join(dir,'tools/acme-license-issuer.html'),'utf8');
 const ui=loadIssuer(html);
 ui.el('pw').value='mat-khau-rat-dai-123';
 await ui.el('create').onclick();
 assert.equal(ui.el('msg').textContent,'');
 const pub=JSON.parse(ui.el('pub').value);
 writeFileSync(join(dir,'src/licensing/issuer-public-key.jwk'),JSON.stringify(pub));

 const {createLicenseGate}=await import(pathToFileURL(join(dir,'src/licensing/gate.js')).href);
 const {createStore}=await import(pathToFileURL(join(dir,'src/licensing/store.js')).href);
 const {fingerprintFrom}=await import(pathToFileURL(join(dir,'src/licensing/machine-identity.js')).href);
 const machine=fingerprintFrom('M1','S1');
 const make=(product='com.acme.kho')=>{const d=mkdtempSync(join(tmpdir(),'standalone-st-'));
  return createLicenseGate({machine,product,store:createStore({directory:d,product,machine})});};
 const day=new Date(Date.now()+2*86400000).toISOString().slice(0,10);

 // not activated yet
 const gate=make();assert.equal(gate.check().ok,false);
 const {request}=gate.beginActivation();
 assert.match(request,/^ACME1\./);
 ui.el('req').value=request;ui.el('exp').value=day;
 await ui.el('issue').onclick();
 assert.equal(ui.el('msg').textContent,'');
 const resp=ui.el('resp').value,file=ui.el('setupText').value;
 assert.match(resp,/^ACMEA1\./);
 // both code and file are required
 assert.throws(()=>gate.complete({mode:'new',response:'',file}),/ACMEA1/);
 assert.throws(()=>gate.complete({mode:'new',response:resp,file:''}),/\.acmesetup/);
 gate.complete({mode:'new',response:resp,file});
 assert.equal(gate.check().ok,true);

 // HTML refuses another product and another vendor's prefix
 const other=make('com.other.app'),r2=other.beginActivation().request;
 ui.el('req').value=r2;await ui.el('issue').onclick();
 assert.match(ui.el('msg').textContent,/ứng dụng khác/);
 ui.el('msg').textContent='';ui.el('req').value='HAK4.'+request.slice(6);await ui.el('issue').onclick();
 assert.match(ui.el('msg').textContent,/Mã yêu cầu không đúng/);

 // a signature from a different issuer key is refused
 const g3=make(),r3=g3.beginActivation().request;
 const ui2=loadIssuer(html);ui2.el('pw').value='mat-khau-khac-rat-dai';await ui2.el('create').onclick();
 ui2.el('req').value=r3;ui2.el('exp').value=day;await ui2.el('issue').onclick();
 assert.throws(()=>g3.complete({mode:'new',response:ui2.el('resp').value,file:ui2.el('setupText').value}),/chữ ký/);

});
test('app without the issuer public key refuses activation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'standalone-nokey-'));
 await writeStandalone(dir,OPTIONS);writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 const {createLicenseGate}=await import(pathToFileURL(join(dir,'src/licensing/gate.js')).href);
 const g=createLicenseGate({machine:'AAAAAAAAAAAAAAAAAAAAAA',product:'com.acme.kho',store:{readLicense:()=>null}});
 assert.match(g.check().reason,/khóa công khai/);
});

test('standalone: password recovery works end to end with the repo\'s own brand and own HTML issuer',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'standalone-rec-'));
 await writeStandalone(dir,OPTIONS);writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 const html=readFileSync(join(dir,'tools/acme-license-issuer.html'),'utf8');
 const ui=loadIssuer(html);ui.el('pw').value='mat-khau-rat-dai-123';await ui.el('create').onclick();
 writeFileSync(join(dir,'src/licensing/issuer-public-key.jwk'),ui.el('pub').value);
 const imp=f=>import(pathToFileURL(join(dir,'src/licensing',f)).href);
 const {createLicenseGate,ISSUER_X}=await imp('gate.js'),{createStore}=await imp('store.js');
 const {createAccountStore}=await imp('account-store.js'),{createRecoveryFlow}=await imp('recovery.js'),{fingerprintFrom}=await imp('machine-identity.js');
 const machine=fingerprintFrom('M2','S2'),product='com.acme.kho',day=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
 const store=createStore({directory:mkdtempSync(join(tmpdir(),'standalone-rec-st-')),product,machine});
 const accounts=createAccountStore(store),gate=createLicenseGate({machine,product,store});
 const issue=async req=>{ui.el('msg').textContent='';ui.el('req').value=req;ui.el('exp').value=day;await ui.el('issue').onclick();
  assert.equal(ui.el('msg').textContent,'');return {response:ui.el('resp').value,file:Buffer.from(ui.el('setupText').value)};};
 // normal activation + account mode
 const a=gate.beginActivation(),ok=await issue(a.request);gate.complete({mode:'new',response:ok.response,file:ok.file});
 await accounts.chooseAccount('quanly','mat-khau-cu-1');
 const events=[];const flow=createRecoveryFlow({issuer:{x:ISSUER_X},machine,product,store,accounts,audit:e=>events.push(e)});
 // recovery: new ACME1. request -> ACMEA1. + .acmesetup from the repo's own HTML
 const {request}=flow.start();assert.match(request,/^ACME1\./);
 const r=await issue(request);assert.match(r.response,/^ACMEA1\./);
 flow.verifyResponse(r.response);
 const {token}=flow.importFile(r.file);
 await flow.reset({user:'quanly',token,newPassword:'mat-khau-moi-2',confirm:'mat-khau-moi-2'});
 await accounts.verify('quanly','mat-khau-moi-2');
 assert.equal(gate.check().ok,true);
 assert.equal(events[0].event,'AUTH_RESET_BY_LICENSE');
 // the token is single use
 await assert.rejects(flow.reset({user:'quanly',token,newPassword:'mat-khau-moi-3',confirm:'mat-khau-moi-3'}));
 // recovery is refused when accounts are off
 const direct=createAccountStore(createStore({directory:mkdtempSync(join(tmpdir(),'standalone-rec-d-')),product,machine}));direct.chooseDirect();
 assert.throws(()=>createRecoveryFlow({issuer:{x:ISSUER_X},machine,product,store,accounts:direct}).start(),/tài khoản đăng nhập đang bật/);
});

test('standalone: the generated gate also ignores any environment override of its issuer key',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'standalone-env-'));
 await writeStandalone(dir,OPTIONS);writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 const ui=loadIssuer(readFileSync(join(dir,'tools/acme-license-issuer.html'),'utf8'));
 ui.el('pw').value='mat-khau-rat-dai-123';await ui.el('create').onclick();
 writeFileSync(join(dir,'src/licensing/issuer-public-key.jwk'),ui.el('pub').value);
 const rogue=loadIssuer(readFileSync(join(dir,'tools/acme-license-issuer.html'),'utf8'));
 rogue.el('pw').value='mat-khau-ke-tan-cong-1';await rogue.el('create').onclick();
 process.env.CI='true';process.env.ACME_LICENSE_QA_ISSUER_JWK=rogue.el('pub').value;
 try{
  const {createLicenseGate}=await import(pathToFileURL(join(dir,'src/licensing/gate.js')).href);
  const {createStore}=await import(pathToFileURL(join(dir,'src/licensing/store.js')).href);
  const g=createLicenseGate({machine:'AAAAAAAAAAAAAAAAAAAAAA',product:'com.acme.kho',store:createStore({directory:mkdtempSync(join(tmpdir(),'standalone-env-st-')),product:'com.acme.kho',machine:'AAAAAAAAAAAAAAAAAAAAAA'})});
  const {request}=g.beginActivation();
  rogue.el('req').value=request;rogue.el('exp').value=new Date(Date.now()+864e5*2).toISOString().slice(0,10);await rogue.el('issue').onclick();
  assert.throws(()=>g.complete({mode:'new',response:rogue.el('resp').value,file:rogue.el('setupText').value}),e=>e.code==='signature');
 }finally{delete process.env.CI;delete process.env.ACME_LICENSE_QA_ISSUER_JWK;}
});

test('standalone: the repo\'s own HTML issuer puts the company in the license; install new/update and the tax-code match work with the generated code',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'standalone-co-'));
 await writeStandalone(dir,OPTIONS);writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 const html=readFileSync(join(dir,'tools/acme-license-issuer.html'),'utf8');
 assert.match(html,/coMst/);assert.doesNotMatch(html,/hak/i);
 const ui=loadIssuer(html);ui.el('pw').value='mat-khau-rat-dai-123';await ui.el('create').onclick();
 writeFileSync(join(dir,'src/licensing/issuer-public-key.jwk'),ui.el('pub').value);
 const imp=f=>import(pathToFileURL(join(dir,'src/licensing',f)).href);
 const {createLicenseGate}=await imp('gate.js'),{createStore}=await imp('store.js'),{fingerprintFrom}=await imp('machine-identity.js');
 const machine=fingerprintFrom('M3','S3'),product='com.acme.kho',day=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
 const store=createStore({directory:mkdtempSync(join(tmpdir(),'standalone-co-st-')),product,machine});
 const gate=createLicenseGate({machine,product,store});
 const issue=async(name,mst,extra={})=>{const {request}=gate.beginActivation();
  ui.el('msg').textContent='';ui.el('req').value=request;ui.el('exp').value=day;ui.el('coName').value=name;ui.el('coMst').value=mst;
  ui.el('coAddr').value=extra.addr||'';ui.el('coPhone').value=extra.phone||'';await ui.el('issue').onclick();
  return {request,error:ui.el('msg').textContent,response:ui.el('resp').value,file:ui.el('setupText').value};};
 // the issuer refuses an empty name or a malformed tax code
 assert.match((await issue('','0100109106')).error,/tên công ty/);
 assert.match((await issue('Công ty Acme','123')).error,/Mã số thuế/);
 // new install: the app shows exactly what the license says
 let r=await issue('Công ty Acme','0100.109.106',{addr:'1 Đường A',phone:'0900000001'});assert.equal(r.error,'');
 assert.throws(()=>gate.complete({response:r.response,file:r.file}),e=>e.code==='install-mode');
 gate.complete({mode:'new',response:r.response,file:r.file});
 assert.deepEqual({...gate.company()},{TenCty:'Công ty Acme',MST:'0100109106',DiaChi:'1 Đường A',SDT:'0900000001'});
 // update: same tax code, changed information, new request + new file
 r=await issue('Công ty Acme Việt Nam','0100109106',{addr:'2 Đường B'});gate.complete({mode:'update',response:r.response,file:r.file});
 assert.equal(gate.company().TenCty,'Công ty Acme Việt Nam');assert.equal(gate.company().DiaChi,'2 Đường B');
 // another company's license (issued by the same issuer) is refused with a clear reason
 r=await issue('Công ty Khác','0312345678');
 assert.throws(()=>gate.complete({mode:'update',response:r.response,file:r.file}),e=>e.code==='company-mismatch'&&/0312345678/.test(e.message)&&/0100109106/.test(e.message));
 r=await issue('Công ty Khác','0312345678');
 assert.throws(()=>gate.complete({mode:'new',response:r.response,file:r.file}),e=>e.code==='company-conflict');
 assert.equal(gate.check().ok,true);
});
