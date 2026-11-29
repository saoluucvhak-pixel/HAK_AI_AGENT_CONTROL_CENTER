// Account mode for HAK apps. Two modes only, chosen at first run / install:
//  - "direct": one user, no account and no password at login (skip). Can be switched to account mode in Settings.
//  - "account": one account (username + password) created at setup; login required.
// Switching account -> direct requires entering the current username/password. No roles, no permissions,
// no multi-user management (the old role/permission/account-creation scheme is retired).
import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {LicenseError} from './protocol.js';

const PARAMS={N:32768,r:8,p:1,keylen:64,maxmem:96*1024*1024};
const hash=(password,salt)=>new Promise((resolve,reject)=>scrypt(password.normalize('NFKC'),salt,PARAMS.keylen,{N:PARAMS.N,r:PARAMS.r,p:PARAMS.p,maxmem:PARAMS.maxmem},(e,k)=>e?reject(e):resolve(k)));
const same=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const bad=message=>{throw new LicenseError(message,'account');};
// Capability held only by recovery.js: business code cannot reset a password without a verified recovery.
export const RECOVERY_PROOF=Symbol('license-recovery');

export function validateCredentials(username,password){
 const u=String(username??'').trim();
 if(u.length<3||u.length>64||/[\u0000-\u001f]/.test(u))bad('Tên đăng nhập cần 3–64 ký tự.');
 if(typeof password!=='string'||password.length<8||password.length>256)bad('Mật khẩu cần tối thiểu 8 ký tự.');
 return u;
}

export function createAccountStore(store,{now=()=>Date.now()}={}){
 let failures=0,lockedUntil=0;
 const read=()=>store.readAccount();
 async function make(username,password){
  const user=validateCredentials(username,password),salt=randomBytes(16);
  return {mode:'account',user,salt:salt.toString('base64'),hash:(await hash(password,salt)).toString('base64'),params:{N:PARAMS.N,r:PARAMS.r,p:PARAMS.p}};
 }
 async function verify(username,password){
  const record=read();
  if(!record||record.mode!=='account')bad('Chưa bật tài khoản đăng nhập.');
  if(now()<lockedUntil)bad('Nhập sai nhiều lần. Thử lại sau ít phút.');
  const salt=Buffer.from(record.salt,'base64');
  const given=await hash(String(password??''),salt);
  const userOk=same(Buffer.from(String(username??'').trim().toLowerCase()),Buffer.from(record.user.toLowerCase()));
  if(!(same(given,Buffer.from(record.hash,'base64'))&&userOk)){
   if(++failures>=5){lockedUntil=now()+60000;failures=0;}
   bad('Sai tên đăng nhập hoặc mật khẩu.');
  }
  failures=0;return true;
 }
 return {
  // null = not chosen yet (first run / install step), 'direct' | 'account'
  mode:()=>read()?.mode??null,
  chooseDirect(){if(read())bad('Chế độ tài khoản đã được chọn.');store.saveAccount({mode:'direct'});},
  async chooseAccount(username,password){if(read())bad('Chế độ tài khoản đã được chọn.');store.saveAccount(await make(username,password));},
  // Settings: direct -> account (create credentials)
  async enable(username,password){if(read()?.mode!=='direct')bad('Chế độ tài khoản đã thay đổi.');store.saveAccount(await make(username,password));},
  // Settings: account -> direct (must prove current username/password)
  async disable(username,password){await verify(username,password);store.saveAccount({mode:'direct'});},
  // Only RecoveryFlow (after a verified license response) may call this. Keeps the user name, unlocks the account.
  async resetByRecovery(password,proof){
   if(proof!==RECOVERY_PROOF)bad('Không được đặt lại mật khẩu bằng đường này.');
   const record=read();
   if(!record||record.mode!=='account')bad('Chỉ phục hồi khi tài khoản đăng nhập đang bật.');
   store.saveAccount(await make(record.user,password));failures=0;lockedUntil=0;
   return {user:record.user};
  },
  verify
 };
}
