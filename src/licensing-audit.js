// Checks whether a target repo already has HAK offline licensing v4, and proposes (never applies) the setup.
import {parseTargetRepo} from './github.js';

// Control Center and the shared skills repo are tooling, not licensed apps.
export const LICENSE_EXEMPT_REPOS=Object.freeze(['saoluucvhak-pixel/HAK_AI_AGENT_CONTROL_CENTER','saoluucvhak-pixel/HAK_AI_SKILLS']);
export const LICENSE_MARKERS=Object.freeze({
 request:/HAK4\./,
 unlock:/hak-unlock-v4/,
 setup:/hak-setup-v4/,
 format:/haksetup-ed25519-v4/,
 publicKey:/aS9Vy_CfraLPjzI_TEcJWjDoccAnhxdN_E54iPQOE_E|d30874bfa60984599b21222284e9b1a14bcd41146f947771531b99b3cf07b34a/
});
const SOURCE_FILE=/\.(?:js|mjs|cjs|ts|cs|py|java|kt|go|rs|json|jwk)$/i;
const SKIP_DIR=/(?:^|\/)(?:node_modules|dist|build|bin|obj|\.git|vendor|coverage)\//;

export function slugify(text){
 return String(text||'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);
}
export function proposeApp({repo,packageJson=null}){
 const build=packageJson&&typeof packageJson==='object'?packageJson.build:null;
 const displayName=String(build?.productName||packageJson?.productName||packageJson?.name||repo).slice(0,80);
 const slug=slugify(repo.replace(/^hak[_-]/i,''))||slugify(displayName)||'app';
 return {displayName,appId:'com.hakgroup.'+slug,source:build?.productName?'build.productName':'repository-name'};
}
// Pure evaluation so it can be tested without network access.
export function evaluateLicensing({files=[],sources=[],packageJson=null,repo}){
 const found={};
 for(const [name,re] of Object.entries(LICENSE_MARKERS))found[name]=sources.some(s=>re.test(s.content||''));
 const keyFile=files.some(f=>/(^|\/)HAK-PublicKey\.jwk$/i.test(f));
 const complete=found.request&&found.unlock&&found.setup&&found.format&&(found.publicKey||keyFile);
 const any=Object.values(found).some(Boolean)||keyFile;
 const status=complete?'present':any?'partial':'missing';
 return {status,markers:found,publicKeyFile:keyFile,proposal:status==='present'?null:proposeApp({repo,packageJson})};
}
export function licensingQuestion(r,repoName){
 if(r.status==='present')return null;
 const p=r.proposal;
 return `Repo ${repoName} ${r.status==='partial'?'mới có một phần':'chưa có'} chức năng cấp phép offline HAK v4. `+
  `Tạo mới với tên hiển thị "${p.displayName}" và mã app ${p.appId}? (Cặp này cần gửi HAK thêm vào productNames của HTML quản trị.)`;
}

export async function auditRepoLicensing(targetRepo,{fetchImpl=fetch,token=process.env.GITHUB_TOKEN}={}){
 const ref=parseTargetRepo(targetRepo);
 if(LICENSE_EXEMPT_REPOS.includes(ref.fullName))return {repository:ref.fullName,status:'exempt',needsDecision:false,question:null};
 const headers={Accept:'application/vnd.github+json','User-Agent':'HAK-Operations-Dashboard'};
 if(token)headers.Authorization='Bearer '+token;
 const get=async url=>{const r=await fetchImpl(url,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error('GitHub HTTP '+r.status);return r.json();};
 try{
  const base='https://api.github.com/repos/'+ref.fullName;
  const tree=await get(base+'/git/trees/HEAD?recursive=1');
  const entries=(tree.tree||[]).filter(e=>e.type==='blob'&&!SKIP_DIR.test(e.path));
  const paths=entries.map(e=>e.path);
  const picks=entries.filter(e=>SOURCE_FILE.test(e.path)&&e.size>0&&e.size<=60000)
   .sort((a,b)=>/licen|activat|hak/i.test(b.path)-/licen|activat|hak/i.test(a.path)).slice(0,40);
  const sources=[];
  for(const e of picks){
   try{const blob=await get(base+'/git/blobs/'+e.sha);if(blob.encoding==='base64')sources.push({path:e.path,content:Buffer.from(blob.content.replace(/\s/g,''),'base64').toString('utf8')});}catch{}
  }
  let packageJson=null;
  const pj=sources.find(s=>s.path==='package.json');
  if(pj){try{packageJson=JSON.parse(pj.content);}catch{}}
  const result=evaluateLicensing({files:paths,sources,packageJson,repo:ref.repo});
  const question=licensingQuestion(result,ref.fullName);
  return {repository:ref.fullName,...result,needsDecision:result.status!=='present',question,truncated:Boolean(tree.truncated)};
 }catch(error){
  return {repository:ref.fullName,status:'unknown',needsDecision:false,question:null,error:String(error.message||error)};
 }
}

export function licensingMissionSection({repository,proposal,reference='skills/hak-offline-licensing/SKILL.md'}){
 return [
  `[HAK_LICENSING_SETUP] ${repository}`,
  `Tên hiển thị: ${proposal.displayName} | Mã app: ${proposal.appId}`,
  `Làm theo skill hak-offline-licensing (${reference}) và mẫu templates/hak-licensing/node trong HAK_AI_AGENT_CONTROL_CENTER: đọc repo để xác định hệ điều hành, ngôn ngữ, màn hình khởi động và cách đóng bộ cài; tự viết bộ tạo yêu cầu HAK4., màn nhập HAKA4. + .haksetup, bộ xác minh Ed25519 (khóa công khai chính thức từ config/licensing/HAK-PublicKey.jwk), lưu trữ bảo vệ theo OS, kiểm tra lại trước mỗi lần chạy.`,
  `Chạy kiểm thử từ chối (máy khác, mã app khác, yêu cầu cũ, hết hạn, sửa chữ ký/file, chạy trực tiếp khi chưa kích hoạt) bằng khóa thử. Báo cặp "${proposal.appId} → ${proposal.displayName}" để HAK thêm vào productNames của HTML quản trị.`
 ].join('\n');
}
