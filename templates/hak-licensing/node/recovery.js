// Admin password recovery by license: request -> response code -> license file -> new password.
// Pure logic (no Electron/HTTP). The recovery token lives only in this process memory: 32 random bytes,
// valid 10 minutes, single use. A new license replaces the old one only after the password was reset.
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {encode,LicenseError,newSession,openSetup,verifyResponse} from './protocol.js';
import {RECOVERY_PROOF,validateCredentials} from './account-store.js';
import {assertSameCompany,companyFromConfig} from './company.js';

const TOKEN_MS=10*60*1000;
const MAX_FILE=32768;
const fail=(message,code='recovery')=>{throw new LicenseError(message,code);};

export function createRecoveryFlow({issuer,machine,product,store,accounts,audit=()=>{},onReset=()=>{},now=()=>Date.now(),requireCompany=true,dataCompany=null}){
 let st={state:'idle'};
 const seconds=()=>Math.floor(now()/1000);
 const need=(...states)=>{
  if(st.state==='verified'&&st.expires<=now()){st={state:'expired'};}
  if(!states.includes(st.state))fail(st.state==='expired'?'Mã phục hồi đã hết hạn. Bắt đầu lại.':'Sai thứ tự các bước phục hồi.');
 };
 return {
  get state(){return st.state;},
  // 1) New request every time (new nonce + new X25519 key); invalidates any earlier attempt and token.
  start(){
   if(accounts.mode()!=='account')fail('Chỉ phục hồi khi tài khoản đăng nhập đang bật.');
   const session=newSession({product,machine:typeof machine==='function'?machine():machine});
   st={state:'started',session};
   return {request:session.wire};
  },
  // 2) The unlock response code alone must pass before a file is accepted.
  verifyResponse(text){
   need('started');
   verifyResponse(String(text||'').replace(/\s+/g,''),issuer.x,st.session);
   st.state='responseOk';
   return {ok:true};
  },
  // 3) The license file: exact pending request, app, device, validity, decrypts to a JSON object.
  importFile(bytes){
   need('responseOk');
   if(!bytes||bytes.length<=0||bytes.length>MAX_FILE)fail('File phải lớn hơn 0 và không quá 32 KB.','invalid');
   const info=openSetup(Buffer.from(bytes),{issuer:issuer.x,session:st.session,machine:typeof machine==='function'?machine():machine,product,now:seconds()});
   // The license company (tax code) must be the company of the data on this machine, otherwise nothing is reset.
   const company=companyFromConfig(info.config,{required:requireCompany});
   if(company){
    const bound=store.readCompany();
    if(!bound)fail('Chưa có dữ liệu công ty trên máy nên không phục hồi bằng giấy phép được.','company-unbound');
    try{assertSameCompany(company,bound,'dữ liệu công ty trên máy');assertSameCompany(company,dataCompany?.(),'dữ liệu của ứng dụng');}
    catch(error){if(error.code==='company-mismatch')fail('Không phục hồi được mật khẩu: '+error.message,'company-mismatch');throw error;}
   }
   st.info=info;st.blob=Buffer.from(bytes);st.token=randomBytes(32);st.expires=now()+TOKEN_MS;st.state='verified';
   return {token:encode(st.token),expiresInMs:TOKEN_MS};
  },
  // Administrator account names the user may choose from (only after the license file verified).
  admins(token){
   need('verified');
   const given=Buffer.from(String(token||''),'base64url');
   if(given.length!==32||!timingSafeEqual(given,st.token))fail('Mã phục hồi không đúng.');
   return {admins:accounts.adminNames()};
  },
  // 4) One use: set the new password of ONE chosen admin account, replace the license, drop sessions, audit.
  async reset({token,user,newPassword,confirm}){
   need('verified');
   const given=Buffer.from(String(token||''),'base64url');
   if(given.length!==32||!timingSafeEqual(given,st.token))fail('Mã phục hồi không đúng.');
   if(typeof newPassword!=='string'||newPassword.length<8)fail('Mật khẩu mới cần tối thiểu 8 ký tự.','password');
   if(newPassword!==confirm)fail('Hai lần nhập mật khẩu không giống nhau.','password');
   const {user:who}=await accounts.resetByRecovery(user,newPassword,RECOVERY_PROOF);
   store.saveLicense({session:{wire:st.session.wire,secret:st.session.secret},authorization:st.blob.toString('base64')});
   audit({event:'AUTH_RESET_BY_LICENSE',user:who,issuedAt:st.info.issuedAt,expiresAt:st.info.expiresAt,
    request:createHash('sha256').update(st.session.wire).digest('hex').slice(0,8)});
   onReset();
   st={state:'done'};
   return {done:true,user:who};
  },
  cancel(){st={state:'idle'};}
 };
}
export {validateCredentials};
