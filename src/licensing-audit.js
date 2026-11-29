// Checks whether a target repo already has HAK offline licensing v4, and proposes (never applies) the setup.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseTargetRepo} from './github.js';

// Control Center and the shared skills repo are tooling, not licensed apps.
export const LICENSE_EXEMPT_REPOS=Object.freeze(['saoluucvhak-pixel/HAK_AI_AGENT_CONTROL_CENTER','saoluucvhak-pixel/HAK_AI_SKILLS']);
export const LICENSE_MARKERS=Object.freeze({
 request:/HAK4\./,
 unlock:/hak-unlock-v4/,
 setup:/hak-setup-v4/,
 format:/haksetup-ed25519-v4/,
 accountMode:/hakaccount|account-mode|AccountStore/i,
 recovery:/AUTH_RESET_BY_LICENSE|RecoveryFlow|recover[./]start/,
 multiAccount:/addAccount|removeAccount|api\/account\/users|multi-?account/i,
 companyBinding:/company-mismatch|company-unbound|assertSameCompany|companyFromConfig/,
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
// The three install/recovery functions the audit reports on: license install, accounts (one user or many), recovery.
export function capabilitySummary({license,accounts,multiAccount,recovery,companyBinding}){
 return {licenseInstall:license,accountChoice:accounts,multiAccount,passwordRecovery:recovery,companyBinding};
}

// Review checklist (a-e). 'block' items stop a release; 'warn' items must be fixed or justified.
export function auditChecklist({files=[],sources=[],accounts='missing',recovery='missing'}){
 const out=[],text=s=>s.content||'';
 const notTest=s=>!/(^|\/)(tests?|__tests__)\//.test(s.path||'')&&!/\.test\./.test(s.path||'');
 if(accounts==='present'&&recovery!=='present')out.push({id:'no-recovery',level:'warn',text:'Có chế độ tài khoản nhưng chưa có đường phục hồi mật khẩu quản trị bằng giấy phép.'});
 if(sources.some(s=>notTest(s)&&/safeStorage/.test(text(s))&&/licen[sc]e|\.haklic|giấy phép/i.test(text(s))))
  out.push({id:'safestorage-license',level:'warn',text:'Lưu giấy phép bằng safeStorage: trên Windows dùng DPAPI CurrentUser trực tiếp (khóa safeStorage không bền khi thoát bằng app.exit).'});
 if(files.some(f=>/(^|\/)policy\.qa\.json$/i.test(f))||sources.some(s=>notTest(s)&&!/(^|\/)(scripts?|ci|\.github)\//.test(s.path||'')&&/['"]--qa-[a-z-]+/.test(text(s))))
  out.push({id:'qa-in-release',level:'block',text:'Mã chứa policy.qa.json hoặc lệnh --qa-* ngoài đường kiểm thử: bản phát hành không được chứa khóa thử hay lệnh qa.'});
 // Reading the issuer / public key from the environment (process.env.X_ISSUER..., env['..._PUBLIC_KEY']) in release code.
 const ENV_KEY=/process\.env\.[A-Z0-9_]*(?:ISSUER|PUBLIC_?KEY)[A-Z0-9_]*|env\[[^\]]*(?:ISSUER|PUBLIC_?KEY)[^\]]*\]/;
 if(sources.some(s=>notTest(s)&&!/(^|\/)(scripts?|ci|\.github)\//.test(s.path||'')&&ENV_KEY.test(text(s))))
  out.push({id:'issuer-env-override',level:'block',text:'Khóa công khai của nhà phát hành đọc từ biến môi trường hoặc cờ: bản phát hành chỉ được tin khóa biên dịch sẵn.'});
 const smoke=sources.filter(s=>/(smoke|accept|nghiem-?thu|qa)/i.test(s.path||'')&&/\.(?:m?js|ts|py)$/.test(s.path||''));
 if(smoke.some(s=>/smoke/i.test(s.path)&&!/mkdtemp|tmpdir|temp/i.test(text(s))))
  out.push({id:'smoke-reuses-data',level:'warn',text:'Script smoke có vẻ dùng lại thư mục dữ liệu; mỗi lần smoke cần thư mục dữ liệu riêng (thư mục giấy phép giữ nguyên).'});
 if(smoke.some(s=>!/diagnos|stack|qa\.json|console\.error/i.test(text(s))))
  out.push({id:'no-diagnostics',level:'warn',text:'Script nghiệm thu không in chẩn đoán (nội dung kết quả và stack rút gọn) khi một ca thất bại.'});
 return out;
}

// Fills the recovery prompt (docs template) with this repo's values; the agent follows it to add the feature.
export function renderRecoveryPrompt({repository,displayName,appId,standalone=false}){
 let t=readFileSync(fileURLToPath(new URL('../templates/hak-licensing/PROMPT_PHUC_HOI_BANG_GIAY_PHEP.md',import.meta.url)),'utf8');
 t=t.replace(/<owner>\/<repo>/g,repository).replace(/<tên hiển thị>/g,displayName).replace(/com\.hakgroup\.<ma-app>/g,appId);
 if(standalone)t+='\n\n> Repo ngoài HAK: thay mọi tiền tố, miền ký và định dạng của HAK (HAK4./HAKA4./.haksetup/hak-*) bằng giá trị trong src/licensing/brand.js của repo này; dùng khóa công khai riêng.\n';
 return t;
}

// Standalone (non-HAK) licensing: own prefixes and issuer key, nothing shared with HAK.
export function proposeStandalone({owner,repo,packageJson=null,overrides={}}){
 const base=proposeApp({repo,packageJson});
 let vendor=slugify(owner).replace(/-/g,'').slice(0,15);
 if(vendor.length<2||/hak/.test(vendor)||/^[0-9]/.test(vendor))vendor=slugify(repo).replace(/-/g,'').slice(0,15);
 if(vendor.length<2||/hak/.test(vendor)||/^[0-9]/.test(vendor))vendor='app';
 const app=slugify(repo).replace(/hak/g,'')||'app';
 return {displayName:overrides.displayName||base.displayName.replace(/hak/ig,'').trim()||repo,
  appId:overrides.productId||`com.${vendor}.${app.slice(0,40)}`,source:base.source};
}
export function evaluateStandalone({files=[],sources=[],packageJson=null,repo,owner='',overrides={}}){
 const has=re=>sources.some(s=>re.test(s.content||''));
 const license=has(/setup-ed25519-v\d/)&&has(/-unlock-v\d/)&&has(/-setup-v\d/)?'present':(has(/ed25519/i)&&has(/licen[sc]e/i)&&has(/machine/i)?'partial':'missing');
 const accounts=has(/hakaccount|account-mode|AccountStore|\.\w+account/i)&&has(/AccountStore|account-mode/i)?'present':'missing';
 const recovery=has(/AUTH_RESET_BY_LICENSE|RecoveryFlow|recover[./]start/)?'present':'missing';
 const multiAccount=has(/addAccount|removeAccount|api\/account\/users|multi-?account/i)?'present':'missing';
 const companyBinding=has(/company-mismatch|company-unbound|assertSameCompany|companyFromConfig/)?'present':'missing';
 const issuerPage=files.some(f=>/(^|\/)[\w-]*-?license-issuer\.html$/i.test(f));
 const legacyAccountHints=evaluateLicensing({files,sources,repo}).legacyAccountHints;
 const status=license==='present'&&accounts==='present'&&multiAccount==='present'&&recovery==='present'&&companyBinding==='present'&&issuerPage?'present':(license==='missing'&&accounts==='missing'&&recovery==='missing'&&companyBinding==='missing'&&!issuerPage?'missing':'partial');
 return {status,license,accounts,multiAccount,recovery,companyBinding,capabilities:capabilitySummary({license,accounts,multiAccount,recovery,companyBinding}),issuerPage,checklist:auditChecklist({files,sources,accounts,recovery}),legacyAccountHints,mode:'standalone',proposal:status==='present'?null:proposeStandalone({owner,repo,packageJson,overrides})};
}
export function standaloneQuestion(r,repoName){
 if(r.status==='present')return null;
 const p=r.proposal,todo=[];
 if(r.license!=='present')todo.push('tạo giấy phép offline riêng (khóa Ed25519 riêng, không liên quan giấy phép HAK)');
 if(!r.issuerPage)todo.push('tạo file HTML cấp phép riêng cho repo này');
 if(r.accounts!=='present')todo.push('thêm lựa chọn khi cài: 1 người sử dụng (bỏ qua) hoặc dùng tài khoản đăng nhập');
 if(r.accounts==='present'&&r.multiAccount!=='present')todo.push('hỗ trợ nhiều tài khoản đăng nhập (tài khoản đầu là quản trị)');
 if(r.recovery!=='present')todo.push('thêm "Quên mật khẩu quản trị" phục hồi bằng giấy phép riêng của repo');
 if(r.companyBinding!=='present')todo.push('gắn thông tin công ty lấy từ giấy phép: tùy chọn "Cài mới" hoặc "Cập nhật thay đổi", đối chiếu mã số thuế khi cài, khi phục hồi mật khẩu và mỗi lần chạy với dữ liệu trên máy, báo rõ lý do khi không khớp');
 const legacy=r.legacyAccountHints?.length?` Sẽ bỏ phân quyền và cách tạo tài khoản cũ (${r.legacyAccountHints.slice(0,3).join(', ')}).`:'';
 const flagged=(r.checklist||[]).filter(c=>c.id!=='no-recovery');
 const notes=flagged.length?` Rà soát phát hiện: ${flagged.map(c=>c.level+': '+c.id).join(', ')}.`:'';
 return `Repo ${repoName} (ngoài HAK): ${todo.join('; ')}. Tên hiển thị "${p.displayName}", mã app ${p.appId}.${legacy} Thực hiện?${notes}`;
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
 const recovery=found.recovery?'present':'missing';
 const multiAccount=found.multiAccount?'present':'missing';
 const companyBinding=found.companyBinding?'present':'missing';
 // Old role/permission/user-creation code is retired by the 2-mode account scheme.
 const legacyAccountHints=[...new Set([
  ...files.filter(f=>/(^|\/)(roles?|permissions?|users?|register|signup)[^/]*\.(?:js|ts|cs|py|html)$/i.test(f)),
  ...sources.filter(s=>/\b(hasPermission|isAdmin|createUser|assignRole|userRole)\b/.test(s.content||'')).map(s=>s.path).filter(Boolean)
 ])].slice(0,20);
 const status=license==='present'&&accounts==='present'&&multiAccount==='present'&&recovery==='present'&&companyBinding==='present'?'present':(license==='missing'&&accounts==='missing'&&recovery==='missing'&&companyBinding==='missing'?'missing':'partial');
 return {status,license,accounts,multiAccount,recovery,companyBinding,capabilities:capabilitySummary({license,accounts,multiAccount,recovery,companyBinding}),checklist:auditChecklist({files,sources,accounts,recovery}),markers:found,publicKeyFile:keyFile,legacyAccountHints,proposal:status==='present'?null:proposeApp({repo,packageJson})};
}
export function licensingQuestion(r,repoName){
 if(r.status==='present')return null;
 const p=r.proposal,todo=[];
 if(r.license!=='present')todo.push(r.license==='partial'?'hoàn thiện cấp phép offline HAK v4':'thêm cấp phép offline HAK v4');
 if(r.accounts!=='present')todo.push('thêm lựa chọn khi cài: 1 người sử dụng (bỏ qua, không cần tài khoản/mật khẩu) hoặc sử dụng tài khoản đăng nhập (tạo tài khoản + mật khẩu; đổi được trong Cấu hình)');
 if(r.accounts==='present'&&r.multiAccount!=='present')todo.push('hỗ trợ nhiều tài khoản đăng nhập (tài khoản đầu là quản trị, quản trị thêm/xóa/đổi mật khẩu)');
 if(r.recovery!=='present')todo.push('thêm "Quên mật khẩu quản trị" phục hồi bằng giấy phép (mã dùng một lần, ngoài kênh API chung)');
 if(r.companyBinding!=='present')todo.push('gắn thông tin công ty lấy từ giấy phép: tùy chọn "Cài mới" hoặc "Cập nhật thay đổi", đối chiếu mã số thuế khi cài, khi phục hồi mật khẩu và mỗi lần chạy với dữ liệu trên máy, báo rõ lý do khi không khớp');
 const legacy=r.legacyAccountHints?.length?` Sẽ bỏ phân quyền và cách tạo tài khoản cũ (${r.legacyAccountHints.slice(0,3).join(', ')}${r.legacyAccountHints.length>3?'…':''}).`:'';
 const flagged=(r.checklist||[]).filter(c=>c.id!=='no-recovery');
 const notes=flagged.length?` Rà soát phát hiện: ${flagged.map(c=>c.level+': '+c.id).join(', ')}.`:'';
 return `Repo ${repoName}: ${todo.join('; ')}. Tên hiển thị "${p.displayName}", mã app ${p.appId}.${legacy} Thực hiện?${notes} (Cặp mã app → tên cần gửi HAK thêm vào productNames của HTML quản trị.)`;
}

export async function auditRepoLicensing(targetRepo,{fetchImpl=fetch,token=process.env.GITHUB_TOKEN,mode='hak',overrides={}}={}){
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
  const standalone=mode==='standalone';
  const result=standalone?evaluateStandalone({files:paths,sources,packageJson,repo:ref.repo,owner:ref.owner,overrides}):evaluateLicensing({files:paths,sources,packageJson,repo:ref.repo});
  const question=standalone?standaloneQuestion(result,ref.fullName):licensingQuestion(result,ref.fullName);
  return {repository:ref.fullName,...result,needsDecision:result.status!=='present',question,truncated:Boolean(tree.truncated)};
 }catch(error){
  return {repository:ref.fullName,status:'unknown',needsDecision:false,question:null,error:String(error.message||error)};
 }
}

export function standaloneMissionSection({repository,proposal,legacyAccountHints=[]}){
 return [
  `[STANDALONE_LICENSING_SETUP] ${repository} (ngoài HAK; không dùng khóa, mã hay HTML của HAK)`,
  `Tên hiển thị: ${proposal.displayName} | Mã app: ${proposal.appId}`,
  `Từ checkout HAK_AI_AGENT_CONTROL_CENTER chạy: node scripts/scaffold-standalone-licensing.mjs --name "${proposal.displayName}" --id ${proposal.appId} --out <thư mục repo đích>. Lệnh sinh src/licensing/* (giao thức, mã máy, lưu trữ bảo vệ, cổng chặn), web/activate.*, web/account.*, tools/<nha-phat-hanh>-license-issuer.html và docs/LICENSING.md với tiền tố, miền ký và khóa riêng.`,
  `Tích hợp vào luồng khởi động thật của app đích (Setup nếu có bộ cài, và app chính): chặn chức năng làm việc đến khi hợp lệ; mọi lối mở trực tiếp phải qua kiểm tra. Chọn khi cài: 1 người sử dụng (Bỏ qua) hoặc sử dụng tài khoản đăng nhập (một hoặc nhiều tài khoản; tài khoản đầu là quản trị, quản trị thêm/xóa/đổi mật khẩu; tạo tài khoản + mật khẩu)${legacyAccountHints.length?'; bỏ phân quyền và tạo tài khoản cũ: '+legacyAccountHints.join(', '):'; bỏ phân quyền và tạo tài khoản cũ nếu có'}.`,
  `Thông tin công ty: chỉ lấy từ giấy phép (payload cấu hình phẳng {TenCty, MST, DiaChi, SDT, ...}, mỗi lần đổi phải cấp lại mã và file); app không có chỗ sửa. Khi cài chọn \"Cài mới\" (thông tin công ty đúng như giấy phép; không đè dữ liệu của công ty khác) hoặc \"Cập nhật thay đổi\" (đối chiếu mã số thuế với dữ liệu trên máy). Phục hồi mật khẩu quản trị và mỗi lần mở app đều đối chiếu mã số thuế của giấy phép với dữ liệu gắn trên máy và dữ liệu của app; không khớp thì khóa app, đề nghị cấp phép lại và nêu rõ lý do (mẫu company.js, gate.js).`,
  `Phục hồi mật khẩu quản trị bằng giấy phép (nếu thiếu): làm theo templates/hak-licensing/PROMPT_PHUC_HOI_BANG_GIAY_PHEP.md và mẫu recovery.js: mã phục hồi dùng một lần trong bộ nhớ (32 byte, 10 phút), kênh recover.* ngoài API chung, chỉ khi tài khoản đăng nhập bật, nhật ký AUTH_RESET_BY_LICENSE. Rà soát: bản phát hành không chứa policy.qa.json hay lệnh --qa-*; Windows lưu bằng DPAPI trực tiếp (không safeStorage); smoke dùng thư mục dữ liệu riêng; script nghiệm thu in chẩn đoán khi thất bại.`,
  `Khóa riêng chỉ nằm trong file sao lưu .key do HTML tạo trên máy quản trị; không commit. Chỉ commit src/licensing/issuer-public-key.jwk do quản trị cung cấp. Kiểm thử bằng khóa thử, mở PR, không phát hành.`
 ].join('\n');
}

export function licensingMissionSection({repository,proposal,reference='skills/hak-offline-licensing/SKILL.md',legacyAccountHints=[]}){
 return [
  `[HAK_LICENSING_SETUP] ${repository}`,
  `Tên hiển thị: ${proposal.displayName} | Mã app: ${proposal.appId}`,
  `Làm theo skill hak-offline-licensing (${reference}) và mẫu templates/hak-licensing/node trong HAK_AI_AGENT_CONTROL_CENTER: đọc repo để xác định hệ điều hành, ngôn ngữ, màn hình khởi động và cách đóng bộ cài; tự viết bộ tạo yêu cầu HAK4., màn nhập HAKA4. + .haksetup, bộ xác minh Ed25519 (khóa công khai chính thức từ config/licensing/HAK-PublicKey.jwk), lưu trữ bảo vệ theo OS, kiểm tra lại trước mỗi lần chạy.`,
  `Tài khoản người dùng, chọn khi cài (mẫu templates/hak-licensing/node/account-store.js và access.js): (1) "1 người sử dụng" = bấm Bỏ qua, đăng nhập không cần tài khoản/mật khẩu, có thể bật tài khoản trong Cấu hình; (2) "Sử dụng tài khoản đăng nhập" = bắt buộc tạo tài khoản + mật khẩu, hỗ trợ một hoặc nhiều tài khoản (tài khoản đầu là quản trị; chỉ quản trị thêm/xóa/đổi mật khẩu; không có vai trò khác); tắt tài khoản phải nhập đúng user/mật khẩu. Bỏ hẳn phân quyền (role/permission) và chức năng tạo tài khoản cũ${legacyAccountHints.length?': '+legacyAccountHints.join(', '):''}. Chỉ sửa mã; không phát hành, không tạo tag/release.`,
  `Thông tin công ty: chỉ lấy từ giấy phép (payload cấu hình phẳng {TenCty, MST, DiaChi, SDT, ...}, mỗi lần đổi phải cấp lại mã và file); app không có chỗ sửa. Khi cài chọn \"Cài mới\" (thông tin công ty đúng như giấy phép; không đè dữ liệu của công ty khác) hoặc \"Cập nhật thay đổi\" (đối chiếu mã số thuế với dữ liệu trên máy). Phục hồi mật khẩu quản trị và mỗi lần mở app đều đối chiếu mã số thuế của giấy phép với dữ liệu gắn trên máy và dữ liệu của app; không khớp thì khóa app, đề nghị cấp phép lại và nêu rõ lý do (mẫu company.js, gate.js).`,
  `Phục hồi mật khẩu quản trị bằng giấy phép (nếu thiếu): làm theo templates/hak-licensing/PROMPT_PHUC_HOI_BANG_GIAY_PHEP.md và mẫu recovery.js: mã phục hồi dùng một lần trong bộ nhớ (32 byte, 10 phút), kênh recover.* ngoài API chung, chỉ khi tài khoản đăng nhập bật, nhật ký AUTH_RESET_BY_LICENSE. Rà soát: bản phát hành không chứa policy.qa.json hay lệnh --qa-*; Windows lưu bằng DPAPI trực tiếp (không safeStorage); smoke dùng thư mục dữ liệu riêng; script nghiệm thu in chẩn đoán khi thất bại.`,
  `Chạy kiểm thử từ chối (máy khác, mã app khác, yêu cầu cũ, hết hạn, sửa chữ ký/file, chạy trực tiếp khi chưa kích hoạt) bằng khóa thử. Báo cặp "${proposal.appId} → ${proposal.displayName}" để HAK thêm vào productNames của HTML quản trị.`
 ].join('\n');
}
