// Standalone offline licensing for repositories OUTSIDE HAK: own prefixes, own domains, own Ed25519 issuer key
// (generated in the browser by the repo's own HTML issuer) and nothing shared with HAK licensing.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const TEMPLATE_DIR=fileURLToPath(new URL('../templates/hak-licensing/node/',import.meta.url));
const CODE_FILES=['protocol.js','machine-identity.js','store.js','gate.js','http.js','account-store.js','access.js','recovery.js','company.js'];
const WEB_FILES=['activate.html','activate.js','account.html','account.js'];
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);

export function deriveBrand({displayName,productId}){
 const m=/^com\.([a-z][a-z0-9]{1,15})\.([a-z0-9][a-z0-9-]{0,39})$/.exec(String(productId||''));
 if(!m)throw new Error('Mã app phải có dạng com.<nha-phat-hanh>.<ma-app> (chữ thường, số, gạch ngang).');
 const vendor=m[1];
 if(/hak/i.test(vendor)||/hak/i.test(m[2]))throw new Error('Giấy phép riêng không dùng không gian tên HAK.');
 const name=String(displayName||'').trim().slice(0,80);
 if(!name||/hak/i.test(name))throw new Error('Cần tên hiển thị của ứng dụng (không dùng tên HAK).');
 const V=vendor.toUpperCase();
 return {vendor,V,productId,displayName:name,issuerName:cap(vendor),app:m[2],
  requestPrefix:`${V}1.`,responsePrefix:`${V}A1.`,fileFormat:`${vendor}setup-ed25519-v1`,
  setupDomain:`${vendor}-setup-v1\n`,unlockDomain:`${vendor}-unlock-v1\n`,hkdfInfo:`${vendor}-license-v1`,
  deviceDomain:`${vendor}-device-v1\n`,stateInfo:`${vendor}-local-state-v1`,vendorFolder:cap(vendor),
  fileExt:`.${vendor}setup`,keyExt:`.${vendor}key`,licenseFile:`license.${vendor}lic`,accountFile:`account.${vendor}account`,companyFile:`company.${vendor}company`,pendingFile:`pending.${vendor}req`,
  envPrefix:`${V}_LICENSE`,cookie:`${vendor}_session`};
}

function brandJs(b){
 const j=JSON.stringify;
 return `// ${b.issuerName} offline licensing brand. Own prefixes, domains and issuer key; not related to any other vendor.
import {readFileSync} from 'node:fs';
// Public key of THIS product's issuer: save the file exported by tools/${b.vendor}-license-issuer.html as issuer-public-key.jwk
function issuerKey(){
 try{return JSON.parse(readFileSync(new URL('./issuer-public-key.jwk',import.meta.url),'utf8')).x||null;}catch{return null;}
}
export const BRAND=Object.freeze({
 name:${j(b.issuerName)},
 requestPrefix:${j(b.requestPrefix)},
 responsePrefix:${j(b.responsePrefix)},
 fileFormat:${j(b.fileFormat)},
 setupDomain:${j(b.setupDomain)},
 unlockDomain:${j(b.unlockDomain)},
 hkdfInfo:${j(b.hkdfInfo)},
 deviceDomain:${j(b.deviceDomain)},
 stateInfo:${j(b.stateInfo)},
 vendorFolder:${j(b.vendorFolder)},
 fileExt:${j(b.fileExt)},
 licenseFile:${j(b.licenseFile)},
 accountFile:${j(b.accountFile)},
 companyFile:${j(b.companyFile)},
 pendingFile:${j(b.pendingFile)},
 envPrefix:${j(b.envPrefix)},
 cookie:${j(b.cookie)},
 issuerX:issuerKey(),
 issuerSha256:null
});
`;
}

// Replaces every vendor-specific literal of the shared template with this product's own.
export function rebrand(text,b){
 let t=text.split(/\r?\n/).filter(l=>!(/^\s*\/\//.test(l)&&/hak/i.test(l))).join('\n');
 const noDot=s=>s.replace(/\.$/,'');
 t=t.replace(/HAKA4/g,noDot(b.responsePrefix)).replace(/HAK4/g,noDot(b.requestPrefix))
  .replace(/\.haksetup/g,b.fileExt).replace(/hak-unlock-v4/g,`${b.vendor}-unlock-v1`).replace(/hak-setup-v4/g,`${b.vendor}-setup-v1`)
  .replace(/HAK_LICENSE/g,b.envPrefix).replace(/hak_session/g,b.cookie)
  .replace(/HAK/g,b.issuerName).replace(/hak/g,b.vendor);
 return t;
}

function issuerHtml(b){
 const c=JSON.stringify({product:b.productId,name:b.displayName,reqPrefix:b.requestPrefix,respPrefix:b.responsePrefix,format:b.fileFormat,
  setupDomain:b.setupDomain,unlockDomain:b.unlockDomain,hkdfInfo:b.hkdfInfo,keyExt:b.keyExt,fileExt:b.fileExt,vendor:b.vendor});
 return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cấp phép ${b.displayName.replace(/[<>&"]/g,'')}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px}section{border:1px solid #8884;border-radius:8px;padding:16px;margin:16px 0}textarea,input{width:100%;box-sizing:border-box;margin:4px 0 10px;font:inherit}button{padding:8px 14px;margin:2px 4px 2px 0}code{word-break:break-all}.err{color:#b00020}</style></head>
<body>
<h1>Cấp phép ${b.displayName.replace(/[<>&"]/g,'')}</h1>
<p>Công cụ chạy offline trong Chrome hoặc Edge cập nhật. Khóa riêng của nhà phát hành nằm trong file sao lưu mã hóa <code>${b.keyExt}</code>; không gửi file này cho người dùng.</p>
<section><h2>1. Khóa của nhà phát hành</h2>
 <label>Mật khẩu bảo vệ khóa <input id="pw" type="password" autocomplete="new-password"></label>
 <button id="create" type="button">Tạo khóa mới</button>
 <label>Hoặc nạp bản sao lưu khóa (${b.keyExt}) <input id="vaultFile" type="file"></label>
 <button id="unlock" type="button">Mở khóa bằng mật khẩu</button>
 <p>Khóa công khai (lưu thành <code>src/licensing/issuer-public-key.jwk</code> trong ứng dụng):</p>
 <textarea id="pub" rows="3" readonly></textarea>
 <button id="dlPub" type="button">Tải khóa công khai</button> <button id="dlKey" type="button">Tải bản sao lưu khóa</button>
</section>
<section><h2>2. Cấp phép cho một máy</h2>
 <label>Mã yêu cầu từ ứng dụng (${b.requestPrefix}…) <textarea id="req" rows="4"></textarea></label>
 <label>Hạn dùng đến hết ngày <input id="exp" type="date"></label>
 <p>Thông tin công ty (nguồn duy nhất của ứng dụng; mỗi lần đổi phải cấp lại mã và file):</p>
 <label>Tên công ty <input id="coName" maxlength="200"></label>
 <label>Mã số thuế (10 số, hoặc 10 số-3 số) <input id="coMst" maxlength="20"></label>
 <label>Địa chỉ <input id="coAddr" maxlength="300"></label>
 <label>Điện thoại <input id="coPhone" maxlength="30"></label>
 <label>Trường bổ sung (JSON chuỗi, tùy chọn) <textarea id="cfg" rows="2">{}</textarea></label>
 <button id="issue" type="button">Tạo mã và file</button>
 <label>Mã phản hồi (${b.responsePrefix}…) <textarea id="resp" rows="3" readonly></textarea></label>
 <label>Nội dung file ${b.fileExt} <textarea id="setupText" rows="3" readonly></textarea></label>
 <button id="dlSetup" type="button">Tải file ${b.fileExt}</button>
</section>
<p id="msg" class="err" role="alert"></p>
<script>
const C=${c};
const enc=new TextEncoder(),$=id=>document.getElementById(id);
const b64=u=>{let s='';for(const x of new Uint8Array(u))s+=String.fromCharCode(x);return btoa(s).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');};
const unb64=(t,len)=>{if(!/^[A-Za-z0-9_-]+$/.test(t||''))throw new Error('Dữ liệu không hợp lệ.');let s=t.replace(/-/g,'+').replace(/_/g,'/');s+='='.repeat((4-s.length%4)%4);const bin=atob(s),a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);if(len&&a.length!==len)throw new Error('Dữ liệu không đúng độ dài.');return a;};
let signKey=null,pubX=null,vault=null;
const fail=e=>{$('msg').textContent=e&&e.message||String(e);};
const dl=(name,text)=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
async function pwKey(pw,salt){const m=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
function show(){$('pub').value=JSON.stringify({kty:'OKP',crv:'Ed25519',x:pubX});}
$('create').onclick=async()=>{try{$('msg').textContent='';const pw=$('pw').value;if(pw.length<10)throw new Error('Mật khẩu cần tối thiểu 10 ký tự.');
 const pair=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);pubX=(await crypto.subtle.exportKey('jwk',pair.publicKey)).x;
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const pk=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(pubX)},await pwKey(pw,salt),pk);
 vault={format:C.vendor+'key-v1',publicKey:{x:pubX},salt:b64(salt),iv:b64(iv),ciphertext:b64(ct)};
 signKey=await crypto.subtle.importKey('pkcs8',pk,'Ed25519',false,['sign']);show();}catch(e){fail(e);}};
$('unlock').onclick=async()=>{try{$('msg').textContent='';const f=$('vaultFile').files[0];if(!f)throw new Error('Chọn file sao lưu khóa.');
 const v=JSON.parse(await f.text());if(v.format!==C.vendor+'key-v1')throw new Error('File sao lưu không đúng định dạng.');
 const pk=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(v.iv,12),additionalData:enc.encode(v.publicKey.x)},await pwKey($('pw').value,unb64(v.salt,16)),unb64(v.ciphertext));
 signKey=await crypto.subtle.importKey('pkcs8',pk,'Ed25519',false,['sign']);pubX=v.publicKey.x;vault=v;show();}catch(e){fail(e.name==='OperationError'?new Error('Sai mật khẩu hoặc file bị sửa.'):e);}};
$('dlPub').onclick=()=>pubX&&dl('issuer-public-key.jwk',JSON.stringify({kty:'OKP',crv:'Ed25519',x:pubX},null,2));
$('dlKey').onclick=()=>vault&&dl('${b.vendor}-issuer'+C.keyExt,JSON.stringify(vault));
function readRequest(wire){if(!wire.startsWith(C.reqPrefix)||wire.length>1024)throw new Error('Mã yêu cầu không đúng.');
 const r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(unb64(wire.slice(C.reqPrefix.length))));
 unb64(r.machine,16);unb64(r.nonce,16);unb64(r.key,32);
 if(r.product!==C.product)throw new Error('Mã yêu cầu thuộc ứng dụng khác ('+r.product+'). Công cụ này chỉ cấp cho '+C.product+'.');return r;}
$('issue').onclick=async()=>{try{$('msg').textContent='';if(!signKey)throw new Error('Tạo hoặc mở khóa trước.');
 const wire=$('req').value.replace(/\\s+/g,'');const r=readRequest(wire);
 const issuedAt=Math.floor(Date.now()/1000),expiresAt=Math.floor(Date.parse($('exp').value+'T23:59:59')/1000);
 if(!Number.isFinite(expiresAt)||expiresAt<=issuedAt)throw new Error('Chọn hạn dùng ở tương lai.');
 const extra=JSON.parse($('cfg').value||'{}');if(!extra||typeof extra!=='object'||Array.isArray(extra))throw new Error('Trường bổ sung phải là đối tượng JSON.');
 const name=$('coName').value.trim(),mst=$('coMst').value.replace(/[\\s.]/g,'');
 if(!name)throw new Error('Nhập tên công ty.');
 if(!/^\\d{10}(-\\d{3})?$/.test(mst))throw new Error('Mã số thuế không hợp lệ (10 số, hoặc 10 số-3 số).');
 const config={...extra,TenCty:name,MST:mst};
 if($('coAddr').value.trim())config.DiaChi=$('coAddr').value.trim();
 if($('coPhone').value.trim())config.SDT=$('coPhone').value.trim();
 const eph=await crypto.subtle.generateKey('X25519',true,['deriveBits']);
 const peer=await crypto.subtle.importKey('raw',unb64(r.key,32),'X25519',false,[]);
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'X25519',public:peer},eph.privateKey,256));
 const ctx=enc.encode(wire),mat=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
 const aes=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:ctx,info:enc.encode(C.hkdfInfo)},mat,{name:'AES-GCM',length:256},false,['encrypt']);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:ctx},aes,enc.encode(JSON.stringify(config)));
 const body=b64(enc.encode(JSON.stringify({request:wire,issuedAt,expiresAt,ephemeral:b64(await crypto.subtle.exportKey('raw',eph.publicKey)),iv:b64(iv),ciphertext:b64(ct)})));
 const sig=b64(await crypto.subtle.sign('Ed25519',signKey,enc.encode(C.setupDomain+body)));
 $('setupText').value=JSON.stringify({format:C.format,body,signature:sig});
 $('resp').value=C.respPrefix+b64(await crypto.subtle.sign('Ed25519',signKey,enc.encode(C.unlockDomain+wire)));}catch(e){fail(e);}};
$('dlSetup').onclick=()=>$('setupText').value&&dl('license'+C.fileExt,$('setupText').value);
</script></body></html>
`;
}

// Returns {path: content} for a repo that adopts its own licensing.
export async function renderStandalone({displayName,productId,storageFolder}={}){
 const b=deriveBrand({displayName,productId});
 const files={};
 for(const name of CODE_FILES)files['src/licensing/'+name]=rebrand(await readFile(join(TEMPLATE_DIR,name),'utf8'),b);
 for(const name of WEB_FILES)files['web/'+name]=rebrand(await readFile(join(TEMPLATE_DIR,'web',name),'utf8'),b);
 files['src/licensing/brand.js']=brandJs(b);
 files['src/licensing/app.json']=JSON.stringify({displayName:b.displayName,productId:b.productId,storageFolder:storageFolder||b.app},null,2)+'\n';
 files[`tools/${b.vendor}-license-issuer.html`]=issuerHtml(b);
 files['docs/LICENSING.md']=`# Cấp phép offline ${b.displayName}

Giấy phép riêng của ứng dụng này, độc lập với mọi nhà phát hành khác. Mã app: \`${b.productId}\`.

1. Mở \`tools/${b.vendor}-license-issuer.html\` trong Chrome/Edge, đặt mật khẩu, bấm **Tạo khóa mới**. Giữ bản sao lưu \`${b.keyExt}\` và mật khẩu ở máy quản trị; không đưa vào repo.
2. Tải khóa công khai và lưu thành \`src/licensing/issuer-public-key.jwk\` (commit file này). Khi chưa có file, ứng dụng từ chối kích hoạt.
3. Người dùng mở ứng dụng, sao chép mã yêu cầu \`${b.requestPrefix}…\` và gửi cho quản trị. Quản trị dán mã, chọn hạn dùng, bấm **Tạo mã và file**, gửi lại mã \`${b.responsePrefix}…\` và file \`${b.fileExt}\`.
4. Ứng dụng yêu cầu cả hai, xác minh chữ ký Ed25519, mã app, mã máy và hạn dùng trước mỗi lần chạy.
   Thông tin công ty (tên, mã số thuế, địa chỉ, điện thoại) nhập trong HTML cấp phép và chỉ nằm trong giấy phép; đổi thông tin thì cấp lại mã và file. Khi cài chọn **Cài mới** hoặc **Cập nhật thay đổi**; cập nhật, phục hồi mật khẩu và mỗi lần mở app đều đối chiếu mã số thuế với dữ liệu trên máy và dữ liệu của app, không khớp thì khóa và nêu lý do.
5. Lựa chọn tài khoản khi cài: **1 người sử dụng** (Bỏ qua) hoặc **sử dụng tài khoản đăng nhập**; xem \`src/licensing/account-store.js\`.
`;
 for(const [path,text] of Object.entries(files)){
  if(/hak/i.test(text))throw new Error('Bộ giấy phép riêng còn chuỗi HAK trong '+path);
 }
 return {brand:b,files};
}

export async function writeStandalone(out,options,{force=false}={}){
 const {brand,files}=await renderStandalone(options);
 for(const [path,text] of Object.entries(files)){
  const target=join(out,path);
  await mkdir(dirname(target),{recursive:true});
  await writeFile(target,text,{flag:force?'w':'wx'});
 }
 return {brand,paths:Object.keys(files)};
}
