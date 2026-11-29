import test from 'node:test';
import assert from 'node:assert/strict';
import {auditRepoLicensing,evaluateLicensing,proposeApp,slugify,LICENSE_EXEMPT_REPOS} from '../src/licensing-audit.js';
import {prepareRepoWorkflow} from '../src/orchestrator.js';

const b64=t=>Buffer.from(t).toString('base64');
function fakeGithub(files){
 return async url=>{
  const u=String(url);
  const ok=body=>({ok:true,status:200,json:async()=>body});
  if(u.includes('/git/trees/'))return ok({tree:Object.entries(files).map(([path,c])=>({type:'blob',path,sha:'sha:'+path,size:c.length}))});
  const m=u.match(/git\/blobs\/sha:(.+)$/);
  if(m)return ok({encoding:'base64',content:b64(files[decodeURIComponent(m[1])])});
  return {ok:false,status:404,json:async()=>({})};
 };
}
test('slug and proposal follow build.productName',()=>{
 assert.equal(slugify('Quản lý Kho Đại'),'quan-ly-kho-dai');
 const p=proposeApp({repo:'HAK_KHO_OFFLINE',packageJson:{build:{productName:'HAK Kho Offline'}}});
 assert.deepEqual(p,{displayName:'HAK Kho Offline',appId:'com.hakgroup.kho-offline',source:'build.productName'});
});
test('repo without licensing: asks and proposes app id/name',async()=>{
 const r=await auditRepoLicensing('saoluucvhak-pixel/HAK_KHO_OFFLINE',{fetchImpl:fakeGithub({'package.json':JSON.stringify({build:{productName:'Kho HAK'}}),'src/main.js':'console.log(1)'})});
 assert.equal(r.status,'missing');assert.equal(r.needsDecision,true);
 assert.match(r.question,/Kho HAK.*com\.hakgroup\.kho-offline/);
});
test('repo with full v4 licensing: no question',async()=>{
 const src='const AccountStore=1,RecoveryFlow=2,addAccount=3,assertSameCompany=4;const a="HAK4.";const b="hak-unlock-v4",c="hak-setup-v4",d="haksetup-ed25519-v4",x="aS9Vy_CfraLPjzI_TEcJWjDoccAnhxdN_E54iPQOE_E"';
 const r=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub({'src/license.js':src})});
 assert.equal(r.status,'present');assert.equal(r.needsDecision,false);
 assert.equal(evaluateLicensing({files:[],sources:[{content:'hak-unlock-v4'}],repo:'x'}).status,'partial');
});
test('Control Center, Skills repo and API failures never trigger licensing questions',async()=>{
 for(const r of LICENSE_EXEMPT_REPOS)assert.equal((await auditRepoLicensing(r,{fetchImpl:()=>{throw new Error('no network')}})).status,'exempt');
 const u=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:async()=>({ok:false,status:403})});
 assert.equal(u.status,'unknown');assert.equal(u.needsDecision,false);
});
test('workflow blocks execution until licensing decision, then adds the setup mission',async()=>{
 const audit=async()=>({repository:'saoluucvhak-pixel/HAK_X',status:'missing',needsDecision:true,question:'Tạo?',proposal:{displayName:'HAK X',appId:'com.hakgroup.x'}});
 const deps={targetRepo:'saoluucvhak-pixel/HAK_X',hakProject:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:audit};
 const asked=await prepareRepoWorkflow(deps);
 assert.equal(asked.readyForExecution,false);assert.equal(asked.licensing.needsDecision,true);
 assert.doesNotMatch(asked.missionPrompt,/HAK_LICENSING_SETUP/);
 const yes=await prepareRepoWorkflow({...deps,licensingConfirmed:true});
 assert.equal(yes.readyForExecution,true);
 assert.match(yes.missionPrompt,/HAK_LICENSING_SETUP[\s\S]*com\.hakgroup\.x → HAK X/);
});
test('without HAK confirmation the audit never runs and nothing is asked',async()=>{
 let called=false;
 const wf=await prepareRepoWorkflow({targetRepo:'someone/other-app',includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:async()=>{called=true;return {needsDecision:true};}});
 assert.equal(called,false);
 assert.equal(wf.licensing.status,'not-applicable');assert.equal(wf.readyForExecution,true);
 assert.doesNotMatch(wf.missionPrompt,/HAK_LICENSING_SETUP/);
});

test('licensed repo without account mode is proposed; legacy roles are reported for removal',async()=>{
 const lic='const a="HAK4.",b="hak-unlock-v4",c="hak-setup-v4",d="haksetup-ed25519-v4",x="aS9Vy_CfraLPjzI_TEcJWjDoccAnhxdN_E54iPQOE_E"';
 const r=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub({'src/license.js':lic,'src/roles.js':'if(hasPermission(u))1','src/app.js':'x'})});
 assert.equal(r.license,'present');assert.equal(r.accounts,'missing');assert.equal(r.needsDecision,true);
 assert.match(r.question,/1 người sử dụng.*tài khoản đăng nhập/);
 assert.ok(r.legacyAccountHints.includes('src/roles.js'));
 assert.match(r.question,/bỏ phân quyền/);
});
test('mission asks for 2 account modes, drops old roles, and forbids releasing',async()=>{
 const audit=async()=>({repository:'saoluucvhak-pixel/HAK_X',status:'missing',needsDecision:true,question:'?',legacyAccountHints:['src/roles.js'],proposal:{displayName:'HAK X',appId:'com.hakgroup.x'}});
 const wf=await prepareRepoWorkflow({targetRepo:'saoluucvhak-pixel/HAK_X',hakProject:true,licensingConfirmed:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:audit});
 assert.match(wf.missionPrompt,/1 người sử dụng[\s\S]*Bỏ qua[\s\S]*tài khoản \+ mật khẩu[\s\S]*src\/roles\.js[\s\S]*không phát hành/);
});

// ---- Standalone (non-HAK) licensing proposal ----
import {mkdtempSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {evaluateStandalone,proposeStandalone} from '../src/licensing-audit.js';

test('standalone proposal never uses the HAK namespace, even for HAK-owned owners',()=>{
 const p=proposeStandalone({owner:'saoluucvhak-pixel',repo:'QL_KHO_Khach',packageJson:{build:{productName:'Kho Khách'}}});
 assert.doesNotMatch(p.appId,/hak/i);
 assert.match(p.appId,/^com\.[a-z][a-z0-9]+\.[a-z0-9-]+$/);
 assert.equal(proposeStandalone({owner:'acme',repo:'inventory'}).appId,'com.acme.inventory');
});
test('non-HAK repo: asks for own license + own HTML issuer + account choice, only in standalone mode',async()=>{
 const fetchImpl=fakeGithub({'src/main.js':'x','package.json':JSON.stringify({name:'inventory'})});
 const asked=await auditRepoLicensing('acme/inventory',{fetchImpl,mode:'standalone'});
 assert.equal(asked.status,'missing');assert.equal(asked.needsDecision,true);
 assert.match(asked.question,/ngoài HAK.*riêng.*không liên quan giấy phép HAK.*HTML cấp phép riêng.*1 người sử dụng/);
 assert.equal(asked.proposal.appId,'com.acme.inventory');
 const full=await auditRepoLicensing('acme/inventory',{fetchImpl:fakeGithub({
  'src/licensing/brand.js':'fileFormat:"acmesetup-ed25519-v1",x="-unlock-v1",y="-setup-v1"',
  'src/licensing/account-store.js':'class AccountStore{ addAccount(){} }; account-mode; AUTH_RESET_BY_LICENSE; assertSameCompany',
  'tools/acme-license-issuer.html':'<html>'}),mode:'standalone'});
 assert.equal(full.status,'present');assert.equal(full.needsDecision,false);
});
test('workflow: standalone mode needs consent, then mission uses the scaffold script; no HAK mission',async()=>{
 const audit=async(r,o)=>({repository:r,status:'missing',needsDecision:true,question:'?',mode:o.mode,legacyAccountHints:[],proposal:{displayName:'Inventory',appId:'com.acme.inventory'}});
 const deps={targetRepo:'acme/inventory',standaloneLicensing:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:audit};
 const asked=await prepareRepoWorkflow(deps);
 assert.equal(asked.readyForExecution,false);
 const yes=await prepareRepoWorkflow({...deps,licensingConfirmed:true});
 assert.match(yes.missionPrompt,/STANDALONE_LICENSING_SETUP[\s\S]*scaffold-standalone-licensing\.mjs[\s\S]*com\.acme\.inventory[\s\S]*không phát hành/);
 assert.doesNotMatch(yes.missionPrompt,/HAK_LICENSING_SETUP/);
 const none=await prepareRepoWorkflow({...deps,standaloneLicensing:false});
 assert.equal(none.licensing.status,'not-applicable');
});
test('scaffold CLI writes the repo files and refuses to overwrite',()=>{
 const out=mkdtempSync(join(tmpdir(),'scaffold-'));
 const run=()=>spawnSync(process.execPath,['scripts/scaffold-standalone-licensing.mjs','--name','Inventory','--id','com.acme.inventory','--out',out],{encoding:'utf8'});
 const a=run();assert.equal(a.status,0,a.stderr);
 assert.ok(existsSync(join(out,'tools/acme-license-issuer.html')));assert.ok(existsSync(join(out,'src/licensing/brand.js')));
 assert.notEqual(run().status,0);
 assert.notEqual(spawnSync(process.execPath,['scripts/scaffold-standalone-licensing.mjs','--name','X','--id','com.hakgroup.x','--out',out],{encoding:'utf8'}).status,0);
});

// ---- Password recovery by license: ask + upgrade ----
import {auditChecklist,renderRecoveryPrompt} from '../src/licensing-audit.js';
const LIC='const a="HAK4.",b="hak-unlock-v4",c="hak-setup-v4",d="haksetup-ed25519-v4",x="aS9Vy_CfraLPjzI_TEcJWjDoccAnhxdN_E54iPQOE_E"';
test('app with licensing and accounts but no recovery is asked to add "Quên mật khẩu quản trị"',async()=>{
 const r=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub({'src/license.js':LIC,'src/auth.js':'class AccountStore{}; account-mode'})});
 assert.equal(r.license,'present');assert.equal(r.accounts,'present');assert.equal(r.recovery,'missing');
 assert.equal(r.needsDecision,true);assert.match(r.question,/Quên mật khẩu quản trị.*giấy phép/);
 assert.ok(r.checklist.some(c=>c.id==='no-recovery'&&c.level==='warn'));
 const done=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub({'src/license.js':LIC,'src/auth.js':'class AccountStore{ addAccount(){} }; account-mode','src/recover.js':'AUTH_RESET_BY_LICENSE RecoveryFlow assertSameCompany'})});
 assert.equal(done.status,'present');assert.equal(done.needsDecision,false);
});
test('review checklist a-e flags the known failure patterns',()=>{
 const ids=auditChecklist({
  files:['build/policy.qa.json'],
  sources:[{path:'src/main.js',content:'safeStorage.encryptString(licenseBlob); if(arg==="--qa-recover-ok")1'},
           {path:'scripts/smoke.mjs',content:'run(dataDir)'},{path:'scripts/accept.mjs',content:'console.log("FAIL")'}],
  accounts:'present',recovery:'missing'}).map(c=>c.id).sort();
 assert.deepEqual(ids,['no-diagnostics','no-recovery','qa-in-release','safestorage-license','smoke-reuses-data']);
 assert.equal(auditChecklist({files:['build/policy.qa.json'],sources:[]}).find(c=>c.id==='qa-in-release').level,'block');
 assert.deepEqual(auditChecklist({files:[],sources:[{path:'tests/x.test.js',content:'"--qa-recover-ok" safeStorage license'}],accounts:'present',recovery:'present'}),[]);
});
test('upgrade flow: after consent the workflow carries the recovery mission and a filled prompt',async()=>{
 const audit=async()=>({repository:'saoluucvhak-pixel/HAK_X',status:'partial',license:'present',accounts:'present',recovery:'missing',needsDecision:true,question:'?',legacyAccountHints:[],checklist:[],proposal:{displayName:'HAK X',appId:'com.hakgroup.x'}});
 const deps={targetRepo:'saoluucvhak-pixel/HAK_X',hakProject:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:audit};
 const asked=await prepareRepoWorkflow(deps);
 assert.equal(asked.readyForExecution,false);assert.equal(asked.licensing.recoveryPrompt,null);
 const yes=await prepareRepoWorkflow({...deps,licensingConfirmed:true});
 assert.match(yes.missionPrompt,/Phục hồi mật khẩu quản trị bằng giấy phép[\s\S]*AUTH_RESET_BY_LICENSE/);
 assert.match(yes.licensing.recoveryPrompt,/saoluucvhak-pixel\/HAK_X[\s\S]*com\.hakgroup\.x/);
 assert.doesNotMatch(yes.licensing.recoveryPrompt,/<owner>|<ma-app>|<tên hiển thị>/);
 const st=renderRecoveryPrompt({repository:'acme/inv',displayName:'Inv',appId:'com.acme.inv',standalone:true});
 assert.match(st,/Repo ngoài HAK[\s\S]*brand\.js/);
});

test('audit reports the three functions and asks for multi-account support when only single-account exists',async()=>{
 const single=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub({'src/license.js':LIC,'src/auth.js':'class AccountStore{}; account-mode','src/recover.js':'AUTH_RESET_BY_LICENSE'})});
 assert.deepEqual(single.capabilities,{licenseInstall:'present',accountChoice:'present',multiAccount:'missing',passwordRecovery:'present',companyBinding:'missing'});
 assert.equal(single.needsDecision,true);
 assert.match(single.question,/nhiều tài khoản đăng nhập \(tài khoản đầu là quản trị/);
 const none=await auditRepoLicensing('acme/inv',{fetchImpl:fakeGithub({'src/main.js':'x'}),mode:'standalone'});
 assert.deepEqual(none.capabilities,{licenseInstall:'missing',accountChoice:'missing',multiAccount:'missing',passwordRecovery:'missing',companyBinding:'missing'});
 const audit=async()=>({repository:'acme/inv',status:'missing',needsDecision:true,question:'?',legacyAccountHints:[],checklist:[],proposal:{displayName:'Inv',appId:'com.acme.inv'}});
 const wf=await prepareRepoWorkflow({targetRepo:'acme/inv',standaloneLicensing:true,licensingConfirmed:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:audit});
 assert.match(wf.missionPrompt,/một hoặc nhiều tài khoản; tài khoản đầu là quản trị/);
 const hak=await prepareRepoWorkflow({targetRepo:'saoluucvhak-pixel/HAK_X',hakProject:true,licensingConfirmed:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:async()=>({repository:'saoluucvhak-pixel/HAK_X',status:'missing',needsDecision:true,question:'?',legacyAccountHints:[],checklist:[],proposal:{displayName:'HAK X',appId:'com.hakgroup.x'}})});
 assert.match(hak.missionPrompt,/một hoặc nhiều tài khoản \(tài khoản đầu là quản trị/);
});

test('review checklist blocks release code that reads the issuer key from the environment',()=>{
 const bad=auditChecklist({files:[],sources:[{path:'src/gate.js',content:"const k=process.env.APP_QA_ISSUER_JWK;"}]});
 assert.ok(bad.some(c=>c.id==='issuer-env-override'&&c.level==='block'));
 assert.ok(auditChecklist({files:[],sources:[{path:'src/gate.js',content:"env[BRAND.envPrefix+'_QA_ISSUER_JWK']"}]}).some(c=>c.id==='issuer-env-override'));
 // tests and CI scripts may inject a test key; unrelated environment use is not flagged
 assert.equal(auditChecklist({files:[],sources:[{path:'tests/gate.test.js',content:'process.env.APP_QA_ISSUER_JWK'}]}).some(c=>c.id==='issuer-env-override'),false);
 assert.equal(auditChecklist({files:[],sources:[{path:'src/app.js',content:'const p=process.env.PORT;const key=publicKey;'}]}).some(c=>c.id==='issuer-env-override'),false);
});

test('app without company binding is asked for it: install new/update, tax code match, clear reason',async()=>{
 const full={'src/license.js':LIC,'src/auth.js':'class AccountStore{ addAccount(){} }; account-mode','src/recover.js':'AUTH_RESET_BY_LICENSE RecoveryFlow'};
 const r=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub(full)});
 assert.equal(r.companyBinding,'missing');assert.equal(r.needsDecision,true);assert.equal(r.capabilities.companyBinding,'missing');
 assert.match(r.question,/Cài mới.*Cập nhật thay đổi.*mã số thuế/);
 const ok=await auditRepoLicensing('saoluucvhak-pixel/HAK_X',{fetchImpl:fakeGithub({...full,'src/company.js':'export function assertSameCompany(){} // company-mismatch'})});
 assert.equal(ok.companyBinding,'present');assert.equal(ok.status,'present');assert.equal(ok.needsDecision,false);
 const audit=async()=>({repository:'saoluucvhak-pixel/HAK_X',status:'partial',license:'present',accounts:'present',multiAccount:'present',recovery:'present',companyBinding:'missing',needsDecision:true,question:'?',legacyAccountHints:[],checklist:[],proposal:{displayName:'HAK X',appId:'com.hakgroup.x'}});
 const wf=await prepareRepoWorkflow({targetRepo:'saoluucvhak-pixel/HAK_X',hakProject:true,licensingConfirmed:true,includeRemoteSkills:true,localSkillsDir:'./no-such-dir',fetchImpl:async()=>({ok:false,status:404,json:async()=>({})}),licensingAudit:audit});
 assert.match(wf.missionPrompt,/Thông tin công ty: chỉ lấy từ giấy phép[\s\S]*Cài mới[\s\S]*Cập nhật thay đổi[\s\S]*mã số thuế[\s\S]*cấp phép lại/);
});
