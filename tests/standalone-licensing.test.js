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
 const el=id=>{if(!els.has(id))els.set(id,{id,value:'',textContent:'',files:[],onclick:null});return els.get(id);};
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
 assert.throws(()=>gate.complete({response:'',file}),/ACMEA1/);
 assert.throws(()=>gate.complete({response:resp,file:''}),/\.acmesetup/);
 gate.complete({response:resp,file});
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
 assert.throws(()=>g3.complete({response:ui2.el('resp').value,file:ui2.el('setupText').value}),/chữ ký/);

});
test('app without the issuer public key refuses activation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'standalone-nokey-'));
 await writeStandalone(dir,OPTIONS);writeFileSync(join(dir,'package.json'),'{"type":"module"}');
 const {createLicenseGate}=await import(pathToFileURL(join(dir,'src/licensing/gate.js')).href);
 const g=createLicenseGate({machine:'AAAAAAAAAAAAAAAAAAAAAA',product:'com.acme.kho',store:{readLicense:()=>null}});
 assert.match(g.check().reason,/khóa công khai/);
});
