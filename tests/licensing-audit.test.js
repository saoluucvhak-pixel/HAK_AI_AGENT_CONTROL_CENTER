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
 const src='const AccountStore=1;const a="HAK4.";const b="hak-unlock-v4",c="hak-setup-v4",d="haksetup-ed25519-v4",x="aS9Vy_CfraLPjzI_TEcJWjDoccAnhxdN_E54iPQOE_E"';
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
