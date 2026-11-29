// Account mode for HAK apps. Two modes only, chosen at first run / install:
//  - "direct": one user, no account and no password at login (skip). Can be switched to account mode in Settings.
//  - "account": one or more login accounts. The first account is the administrator (minimal admin flag);
//    administrators add/remove accounts and change passwords. There are no roles or fine-grained permissions.
// Switching account -> direct requires the username/password of an administrator.
import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {LicenseError} from './protocol.js';

const PARAMS={N:32768,r:8,p:1,keylen:64,maxmem:96*1024*1024};
const MAX_ACCOUNTS=50;
const hash=(password,salt)=>new Promise((resolve,reject)=>scrypt(password.normalize('NFKC'),salt,PARAMS.keylen,{N:PARAMS.N,r:PARAMS.r,p:PARAMS.p,maxmem:PARAMS.maxmem},(e,k)=>e?reject(e):resolve(k)));
const same=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const bad=message=>{throw new LicenseError(message,'account');};
const key=u=>String(u??'').trim().toLowerCase();
// Capability held only by recovery.js: business code cannot reset a password without a verified recovery.
export const RECOVERY_PROOF=Symbol('license-recovery');

export function validateCredentials(username,password){
 const u=String(username??'').trim();
 if(u.length<3||u.length>64||/[\u0000-\u001f]/.test(u))bad('Tên đăng nhập cần 3–64 ký tự.');
 if(typeof password!=='string'||password.length<8||password.length>256)bad('Mật khẩu cần tối thiểu 8 ký tự.');
 return u;
}

export function createAccountStore(store,{now=()=>Date.now()}={}){
 const attempts=new Map(); // per username: {failures,lockedUntil}; one user's mistakes never lock the others
 // Reads the record; migrates the first single-account format to {accounts:[admin]}.
 function load(){
  const r=store.readAccount();
  if(!r)return null;
  if(r.mode==='account'&&!Array.isArray(r.accounts)&&r.user)return {mode:'account',accounts:[{user:r.user,salt:r.salt,hash:r.hash,params:r.params,admin:true}]};
  return r;
 }
 const accountsOf=()=>{const r=load();return r?.mode==='account'?r.accounts:[];};
 const save=accounts=>store.saveAccount({mode:'account',accounts});
 async function make(username,password,admin){
  const user=validateCredentials(username,password),salt=randomBytes(16);
  return {user,salt:salt.toString('base64'),hash:(await hash(password,salt)).toString('base64'),params:{N:PARAMS.N,r:PARAMS.r,p:PARAMS.p},admin:Boolean(admin)};
 }
 function bucket(user){
  const k=key(user).slice(0,64);
  if(!attempts.has(k)){if(attempts.size>1000)attempts.clear();attempts.set(k,{failures:0,lockedUntil:0});}
  return attempts.get(k);
 }
 async function verify(username,password){
  if(load()?.mode!=='account')bad('Chưa bật tài khoản đăng nhập.');
  const b=bucket(username);
  if(now()<b.lockedUntil)bad('Nhập sai nhiều lần. Thử lại sau ít phút.');
  const list=accountsOf(),found=list.find(a=>key(a.user)===key(username));
  // Hash even for unknown users so timing does not reveal which names exist.
  const salt=found?Buffer.from(found.salt,'base64'):Buffer.alloc(16);
  const given=await hash(String(password??''),salt);
  if(!found||!same(given,Buffer.from(found.hash,'base64'))){
   if(++b.failures>=5){b.lockedUntil=now()+60000;b.failures=0;}
   bad('Sai tên đăng nhập hoặc mật khẩu.');
  }
  b.failures=0;
  return {user:found.user,admin:found.admin===true};
 }
 const admins=()=>accountsOf().filter(a=>a.admin);
 return {
  // null = not chosen yet (first run / install step), 'direct' | 'account'
  mode:()=>load()?.mode??null,
  chooseDirect(){if(load())bad('Chế độ tài khoản đã được chọn.');store.saveAccount({mode:'direct'});},
  async chooseAccount(username,password){if(load())bad('Chế độ tài khoản đã được chọn.');save([await make(username,password,true)]);},
  // Settings: direct -> account (the new first account is the administrator)
  async enable(username,password){if(load()?.mode!=='direct')bad('Chế độ tài khoản đã thay đổi.');save([await make(username,password,true)]);},
  // Settings: account -> direct, requires an administrator's username/password
  async disable(username,password){const who=await verify(username,password);if(!who.admin)bad('Cần tài khoản quản trị.');store.saveAccount({mode:'direct'});},
  list:()=>accountsOf().map(a=>({user:a.user,admin:a.admin===true})),
  adminNames:()=>admins().map(a=>a.user),
  // Administrator operations (the HTTP layer checks that the caller's session is an administrator).
  async addAccount(username,password,{admin=false}={}){
   const list=accountsOf();
   if(!list.length)bad('Chưa bật tài khoản đăng nhập.');
   if(list.length>=MAX_ACCOUNTS)bad('Đã đủ số tài khoản tối đa.');
   const entry=await make(username,password,admin);
   if(list.some(a=>key(a.user)===key(entry.user)))bad('Tên đăng nhập đã tồn tại.');
   save([...list,entry]);return {user:entry.user,admin:entry.admin};
  },
  removeAccount(username){
   const list=accountsOf(),target=list.find(a=>key(a.user)===key(username));
   if(!target)bad('Không tìm thấy tài khoản.');
   if(target.admin&&admins().length<=1)bad('Phải còn ít nhất một tài khoản quản trị.');
   save(list.filter(a=>a!==target));
  },
  async setPassword(username,password){
   const list=accountsOf(),i=list.findIndex(a=>key(a.user)===key(username));
   if(i<0)bad('Không tìm thấy tài khoản.');
   const next=await make(list[i].user,password,list[i].admin);
   save(list.map((a,n)=>n===i?next:a));
  },
  // Only RecoveryFlow (after a verified license response) may call this: resets exactly one ADMIN account,
  // keeps every other account, and unlocks that account.
  async resetByRecovery(username,password,proof){
   if(proof!==RECOVERY_PROOF)bad('Không được đặt lại mật khẩu bằng đường này.');
   const list=accountsOf(),i=list.findIndex(a=>key(a.user)===key(username));
   if(!list.length)bad('Chỉ phục hồi khi tài khoản đăng nhập đang bật.');
   if(i<0||!list[i].admin)bad('Chọn một tài khoản quản trị.');
   const next=await make(list[i].user,password,true);
   save(list.map((a,n)=>n===i?next:a));
   attempts.delete(key(list[i].user));
   return {user:list[i].user};
  },
  verify
 };
}
