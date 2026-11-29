import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {issuerFromJwk,LicenseError,newSession,openSetup,verifyResponse} from './protocol.js';
import {machineFingerprint} from './machine-identity.js';
import {createStore,defaultDirectory} from './store.js';
import {BRAND} from './brand.js';
import {assertSameCompany,companyFromConfig,describe} from './company.js';

// app.json = {displayName, productId, storageFolder}; the scaffold fills it from the target repo packaging config.
export const appInfo=Object.freeze(JSON.parse(readFileSync(fileURLToPath(new URL('./app.json',import.meta.url)),'utf8')));
// Issuer Ed25519 public key (BRAND.issuerX) embedded in the verifier.
export const ISSUER_X=BRAND.issuerX;
export const ISSUER_SHA256=BRAND.issuerSha256;

// The issuer key is the one compiled into BRAND. There is deliberately no environment variable or flag that
// changes it; automated tests pass their own key explicitly: createLicenseGate({issuer:{x,qa:true}}).
const RELEASE_ISSUER=Object.freeze({x:ISSUER_X,qa:false});

// requireCompany (default true): the license must carry the company (name + tax code) and it must match the data on this machine.
// dataCompany: optional callback returning the company stored in the app's own data, e.g. () => ({MST, TenCty}) or null.
export function createLicenseGate({issuer=RELEASE_ISSUER,machine=null,store=null,now=()=>Math.floor(Date.now()/1000),product=appInfo.productId,requireCompany=true,dataCompany=null}={}){
 const deviceCode=()=>machine??machineFingerprint();
 const storage=()=>store??createStore({directory:defaultDirectory(appInfo.storageFolder),product,machine:deviceCode()});
 let lastCheck={ok:false,reason:'Chưa kích hoạt'};
 // Every launch: the license company must be the company bound to this machine and the company in the app data.
 function verifyAgainstMachine(company){
  const bound=storage().readCompany();
  if(!bound)throw new LicenseError('Chưa gắn thông tin công ty vào ứng dụng. Chọn "Cài mới" hoặc "Cập nhật thay đổi" khi kích hoạt.','company-unbound');
  assertSameCompany(company,bound,'dữ liệu công ty đã gắn trên máy');
  assertSameCompany(company,dataCompany?.(),'dữ liệu của ứng dụng');
  return bound;
 }
 // Re-verifies signature, product, device code and expiry against the stored authorization. Run before every use.
 function check(){
  try{
   if(!issuer.x)throw new LicenseError('Chưa cấu hình khóa công khai của nhà phát hành.','issuer');
   const saved=storage().readLicense();
   if(!saved||!saved.session||typeof saved.authorization!=='string')throw new LicenseError('Cần mã phản hồi cho lần cài này.','missing');
   const info=openSetup(Buffer.from(saved.authorization,'base64'),{issuer:issuer.x,session:saved.session,machine:deviceCode(),product,now:now()});
   const company=companyFromConfig(info.config,{required:requireCompany});
   if(company)verifyAgainstMachine(company);
   lastCheck={ok:true,expiresAt:info.expiresAt,config:info.config,company};
  }catch(error){lastCheck={ok:false,reason:error instanceof LicenseError?error.message:'Không đọc được giấy phép '+BRAND.name+' trên máy này.',code:error.code||'storage'};}
  return lastCheck;
 }
 // Fresh request every time: new nonce + new X25519 pair; replaces any older pending request.
 function beginActivation(){
  const session=newSession({product,machine:deviceCode()});
  storage().savePending(session);
  return {request:session.wire,product,displayName:appInfo.displayName};
 }
 // mode: 'new' (company information = the license, as issued) or 'update' (same company, new license/changes).
 function complete({response,file,mode}){
  const session=storage().readPending();
  if(!session)throw new LicenseError('Không có yêu cầu kích hoạt đang chờ. Tạo mã yêu cầu mới.','request');
  verifyResponse(String(response||'').replace(/\s+/g,''),issuer.x,session);
  const blob=Buffer.isBuffer(file)?file:Buffer.from(file||'','utf8');
  const info=openSetup(blob,{issuer:issuer.x,session,machine:deviceCode(),product,now:now()});
  const company=companyFromConfig(info.config,{required:requireCompany});
  let binding=null;
  if(company){
   if(mode!=='new'&&mode!=='update')throw new LicenseError('Chọn "Cài mới" hoặc "Cập nhật thay đổi".','install-mode');
   const bound=storage().readCompany(),when=new Date(now()*1000).toISOString();
   if(mode==='new'){
    // New install never overwrites the data of another company.
    try{if(bound)assertSameCompany(company,bound,'dữ liệu công ty đã có trên máy');assertSameCompany(company,dataCompany?.(),'dữ liệu của ứng dụng');}
    catch(error){if(error.code!=='company-mismatch')throw error;
     throw new LicenseError(`Không thể cài mới: máy đang có dữ liệu của công ty khác với giấy phép ${describe(company)}. ${error.message.split(': ').slice(1).join(': ')} Chọn "Cập nhật thay đổi" với giấy phép đúng công ty, hoặc xóa dữ liệu cũ rồi cài mới.`,'company-conflict');}
    binding={...company,boundAt:bound?.boundAt??when};
   }else{
    if(!bound)throw new LicenseError('Chưa có dữ liệu công ty trên máy để cập nhật. Chọn "Cài mới".','company-unbound');
    assertSameCompany(company,bound,'dữ liệu công ty đã gắn trên máy');
    assertSameCompany(company,dataCompany?.(),'dữ liệu của ứng dụng');
    binding={...company,boundAt:bound.boundAt,updatedAt:when};
   }
  }
  storage().saveLicense({session,authorization:blob.toString('base64')});
  if(binding)storage().saveCompany(binding);
  storage().clearPending();
  lastCheck={ok:true,expiresAt:info.expiresAt,config:info.config,company};
  return {expiresAt:info.expiresAt,company:company?{TenCty:company.TenCty,MST:company.MST}:null};
 }
 const status=()=>{
  const c=check();
  const bound=c.ok?null:storage().readCompany();
  return {activated:c.ok,expiresAt:c.expiresAt??null,reason:c.ok?null:c.reason,code:c.ok?null:c.code,qa:issuer.qa,product,displayName:appInfo.displayName,machine:deviceCode(),requireCompany,
   company:c.company?{TenCty:c.company.TenCty,MST:c.company.MST}:null,boundCompany:bound?{TenCty:bound.TenCty,MST:bound.MST}:null};
 };
 // Read-only: company information is whatever the current license says; the app cannot edit it.
 const company=()=>lastCheck.ok?lastCheck.company:null;
 const resetCompanyBinding=()=>storage().clearCompany(); // only after the app wiped the old company's data
 return {check,beginActivation,complete,status,company,resetCompanyBinding,get issuerQa(){return issuer.qa;}};
}
