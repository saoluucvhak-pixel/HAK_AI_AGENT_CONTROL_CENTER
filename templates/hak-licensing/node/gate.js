import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {issuerFromJwk,LicenseError,newSession,openSetup,verifyResponse} from './protocol.js';
import {machineFingerprint} from './machine-identity.js';
import {createStore,defaultDirectory} from './store.js';
import {BRAND} from './brand.js';

// app.json = {displayName, productId, storageFolder}; the scaffold fills it from the target repo packaging config.
export const appInfo=Object.freeze(JSON.parse(readFileSync(fileURLToPath(new URL('./app.json',import.meta.url)),'utf8')));
// Issuer Ed25519 public key (BRAND.issuerX) embedded in the verifier.
export const ISSUER_X=BRAND.issuerX;
export const ISSUER_SHA256=BRAND.issuerSha256;

// QA issuer: only for automated tests/CI (NODE_ENV=test or CI=true). Never used in release runs.
export function resolveIssuer(env=process.env){
 const qa=env[BRAND.envPrefix+'_QA_ISSUER_JWK'];
 if(qa&&(env.NODE_ENV==='test'||env.CI==='true')){
  return {x:issuerFromJwk(JSON.parse(qa)),qa:true};
 }
 return {x:ISSUER_X,qa:false};
}

export function createLicenseGate({issuer=resolveIssuer(),machine=null,store=null,now=()=>Math.floor(Date.now()/1000),product=appInfo.productId}={}){
 const deviceCode=()=>machine??machineFingerprint();
 const storage=()=>store??createStore({directory:defaultDirectory(appInfo.storageFolder),product,machine:deviceCode()});
 let lastCheck={ok:false,reason:'Chưa kích hoạt'};
 // Re-verifies signature, product, device code and expiry against the stored authorization. Run before every use.
 function check(){
  try{
   if(!issuer.x)throw new LicenseError('Chưa cấu hình khóa công khai của nhà phát hành.','issuer');
   const saved=storage().readLicense();
   if(!saved||!saved.session||typeof saved.authorization!=='string')throw new LicenseError('Cần mã phản hồi cho lần cài này.','missing');
   const info=openSetup(Buffer.from(saved.authorization,'base64'),{issuer:issuer.x,session:saved.session,machine:deviceCode(),product,now:now()});
   lastCheck={ok:true,expiresAt:info.expiresAt,config:info.config};
  }catch(error){lastCheck={ok:false,reason:error instanceof LicenseError?error.message:'Không đọc được giấy phép '+BRAND.name+' trên máy này.',code:error.code||'storage'};}
  return lastCheck;
 }
 // Fresh request every time: new nonce + new X25519 pair; replaces any older pending request.
 function beginActivation(){
  const session=newSession({product,machine:deviceCode()});
  storage().savePending(session);
  return {request:session.wire,product,displayName:appInfo.displayName};
 }
 function complete({response,file}){
  const session=storage().readPending();
  if(!session)throw new LicenseError('Không có yêu cầu kích hoạt đang chờ. Tạo mã yêu cầu mới.','request');
  verifyResponse(String(response||'').replace(/\s+/g,''),issuer.x,session);
  const blob=Buffer.isBuffer(file)?file:Buffer.from(file||'','utf8');
  const info=openSetup(blob,{issuer:issuer.x,session,machine:deviceCode(),product,now:now()});
  storage().saveLicense({session,authorization:blob.toString('base64')});
  storage().clearPending();
  lastCheck={ok:true,expiresAt:info.expiresAt,config:info.config};
  return {expiresAt:info.expiresAt};
 }
 const status=()=>{
  const c=check();
  return {activated:c.ok,expiresAt:c.expiresAt??null,reason:c.ok?null:c.reason,qa:issuer.qa,product,displayName:appInfo.displayName,machine:deviceCode()};
 };
 return {check,beginActivation,complete,status,get issuerQa(){return issuer.qa;}};
}
