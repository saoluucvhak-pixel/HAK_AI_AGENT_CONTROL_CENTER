// Checks whether a target repo already has HAK offline licensing v4, and proposes (never applies) the setup.
import {parseTargetRepo} from './github.js';

// Control Center and the shared skills repo are tooling, not licensed apps.
export const LICENSE_EXEMPT_REPOS=Object.freeze(['saoluucvhak-pixel/HAK_AI_AGENT_CONTROL_CENTER','saoluucvhak-pixel/HAK_AI_SKILLS']);
export const LICENSE_MARKERS=Object.freeze({
 request:/HAK4\./,
 unlock:/hak-unlock-v4/,
 setup:/hak-setup-v4/,
 format:/haksetup-ed25519-v4/,
 accountMode:/hakaccount|account-mode|AccountStore/i,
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
 const licenseComplete=found.request&&found.unlock&&found.setup&&found.format&&(found.publicKey||keyFile);
 const licenseAny=found.request||found.unlock||found.setup||found.format||found.publicKey||keyFile;
 const license=licenseComplete?'present':licenseAny?'partial':'missing';
 const accounts=found.accountMode?'present':'missing';
 // Old role/permission/user-creation code is retired by the 2-mode account scheme.
 const legacyAccountHints=[...new Set([
  ...files.filter(f=>/(^|\/)(roles?|permissions?|users?|register|signup)[^/]*\.(?:js|ts|cs|py|html)$/i.test(f)),
  ...sources.filter(s=>/\b(hasPermission|isAdmin|createUser|assignRole|userRole)\b/.test(s.content||'')).map(s=>s.path).filter(Boolean)
 ])].slice(0,20);
 const status=license==='present'&&accounts==='present'?'present':(license==='missing'&&accounts==='missing'?'missing':'partial');
 return {status,license,accounts,markers:found,publicKeyFile:keyFile,legacyAccountHints,proposal:status==='present'?null:proposeApp({repo,packageJson})};
}
export function licensingQuestion(r,repoName){
 if(r.status==='present')return null;
 const p=r.proposal,todo=[];
 if(r.license!=='present')todo.push(r.license==='partial'?'hoàn thiện cấp phép offline HAK v4':'thêm cấp phép offline HAK v4');
 if(r.accounts!=='present')todo.push('thêm lựa chọn khi cài: 1 người sử dụng (bỏ qua, không cần tài khoản/mật khẩu) hoặc sử dụng tài khoản đăng nhập (tạo tài khoản + mật khẩu; đổi được trong Cấu hình)');
 const legacy=r.legacyAccountHints?.length?` Sẽ bỏ phân quyền và cách tạo tài khoản cũ (${r.legacyAccountHints.slice(0,3).join(', ')}${r.legacyAccountHints.length>3?'…':''}).`:'';
 return `Repo ${repoName}: ${todo.join('; ')}. Tên hiển thị "${p.displayName}", mã app ${p.appId}.${legacy} Thực hiện? (Cặp mã app → tên cần gửi HAK thêm vào productNames của HTML quản trị.)`;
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

export function licensingMissionSection({repository,proposal,reference='skills/hak-offline-licensing/SKILL.md',legacyAccountHints=[]}){
 return [
  `[HAK_LICENSING_SETUP] ${repository}`,
  `Tên hiển thị: ${proposal.displayName} | Mã app: ${proposal.appId}`,
  `Làm theo skill hak-offline-licensing (${reference}) và mẫu templates/hak-licensing/node trong HAK_AI_AGENT_CONTROL_CENTER: đọc repo để xác định hệ điều hành, ngôn ngữ, màn hình khởi động và cách đóng bộ cài; tự viết bộ tạo yêu cầu HAK4., màn nhập HAKA4. + .haksetup, bộ xác minh Ed25519 (khóa công khai chính thức từ config/licensing/HAK-PublicKey.jwk), lưu trữ bảo vệ theo OS, kiểm tra lại trước mỗi lần chạy.`,
  `Tài khoản người dùng, chọn khi cài (mẫu templates/hak-licensing/node/account-store.js và access.js): (1) "1 người sử dụng" = bấm Bỏ qua, đăng nhập không cần tài khoản/mật khẩu, có thể bật tài khoản trong Cấu hình; (2) "Sử dụng tài khoản đăng nhập" = bắt buộc tạo tài khoản + mật khẩu; tắt tài khoản phải nhập đúng user/mật khẩu. Bỏ hẳn phân quyền (role/permission) và chức năng tạo tài khoản cũ${legacyAccountHints.length?': '+legacyAccountHints.join(', '):''}. Chỉ sửa mã; không phát hành, không tạo tag/release.`,
  `Chạy kiểm thử từ chối (máy khác, mã app khác, yêu cầu cũ, hết hạn, sửa chữ ký/file, chạy trực tiếp khi chưa kích hoạt) bằng khóa thử. Báo cặp "${proposal.appId} → ${proposal.displayName}" để HAK thêm vào productNames của HTML quản trị.`
 ].join('\n');
}
