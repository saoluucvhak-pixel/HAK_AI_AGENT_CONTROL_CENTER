// HTTP layer for the account mode. Use AFTER the license gate: license first, then account choice/login.
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {LicenseError} from './protocol.js';
import {BRAND} from './brand.js';
import {hostOk} from './http.js';

const SESSION_MS=12*3600*1000;
const cookieAttrs='HttpOnly; SameSite=Strict; Path=/';
const asset=name=>fileURLToPath(new URL(process.env[BRAND.envPrefix+'_WEB_DIR']?'file://'+process.env[BRAND.envPrefix+'_WEB_DIR'].replace(/\/?$/,'/')+name:'../../web/'+name,import.meta.url));
const json=(res,status,body,headers={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(body));};
async function readBody(req,limit=8000){let n=0;const parts=[];for await(const p of req){n+=p.length;if(n>limit)throw new LicenseError('Dữ liệu gửi lên quá lớn.');parts.push(p);}try{return JSON.parse(Buffer.concat(parts).toString('utf8')||'{}');}catch{throw new LicenseError('Dữ liệu gửi lên không hợp lệ.');}}

export function createAccessControl(accounts,{enforce=true,now=()=>Date.now(),recovery=null}={}){
 const sessions=new Map();
 const cookieOf=req=>(String(req.headers.cookie||'').match(new RegExp('(?:^|;\\s*)'+BRAND.cookie+'=([A-Za-z0-9_-]{43})'))||[])[1];
 function open(who={}){const id=randomBytes(32).toString('base64url');sessions.set(id,{exp:now()+SESSION_MS,user:who.user??null,admin:who.admin===true});return id;}
 function allowed(req){
  if(!enforce)return true;
  const mode=accounts.mode();
  if(mode==='direct')return true;
  if(mode!=='account')return false;
  return Boolean(current(req));
 }
 // {user,admin} of the signed-in session (direct mode: the single user acts as administrator), else null.
 function current(req){
  if(!enforce||accounts.mode()==='direct')return {user:null,admin:true};
  const id=cookieOf(req),s=id&&sessions.get(id);
  if(s&&s.exp>now())return {user:s.user,admin:s.admin};
  if(id)sessions.delete(id);
  return null;
 }
 // Revokes every session of one account (removed account, changed password).
 function dropUser(username){
  const k=String(username??'').trim().toLowerCase();
  for(const [id,s] of sessions)if(String(s.user??'').toLowerCase()===k)sessions.delete(id);
 }
 return {allowed,current,open,dropUser,close:req=>sessions.delete(cookieOf(req)),clear:()=>sessions.clear(),accounts,recovery};
}

// Returns true when the request was answered here (account API, choose/login page, or 423 lock).
export async function handleAccessRoute(req,res,path,{access,origin}){
 const accounts=access.accounts;
 if((path.startsWith('/api/account/')||((path==='/'||path==='/index.html'||path==='/account.js')&&!access.allowed(req)))&&!hostOk(req,origin)){json(res,403,{error:'Host không hợp lệ.'});return true;}
 if(path==='/api/account/status'&&req.method==='GET'){
  const me=access.current(req);
  json(res,200,{mode:accounts.mode(),signedIn:Boolean(me),user:me?.user??null,admin:me?.admin===true});return true;
 }
 if(path==='/api/account/users'&&req.method==='GET'){ // administrators only
  const me=access.current(req);
  if(!me||!me.admin){json(res,403,{error:'Cần tài khoản quản trị.'});return true;}
  json(res,200,{users:accounts.list()});return true;
 }
 if(path.startsWith('/api/account/')){
  if(req.method!=='POST'){res.writeHead(405);res.end('Method Not Allowed');return true;}
  if(req.headers.origin!==origin){json(res,403,{error:'Chỉ nhận yêu cầu từ giao diện cục bộ.'});return true;}
  try{
   const b=await readBody(req,path==='/api/account/recover/file'?60000:8000);
   // Recovery channel: separate from the app API and from the session gate; same-origin only.
   if(path.startsWith('/api/account/recover/')){
    const flow=access.recovery;
    if(!flow)throw new LicenseError('Ứng dụng chưa bật phục hồi mật khẩu.');
    if(path==='/api/account/recover/start'){json(res,200,flow.start());return true;}
    if(path==='/api/account/recover/response'){json(res,200,flow.verifyResponse(b.response));return true;}
    if(path==='/api/account/recover/file'){json(res,200,flow.importFile(Buffer.from(String(b.file||''),'base64')));return true;}
    if(path==='/api/account/recover/admins'){json(res,200,flow.admins(b.token));return true;}
    if(path==='/api/account/recover/reset'){json(res,200,await flow.reset(b));return true;}
    res.writeHead(404);res.end('Not Found');return true;
   }
   if(path==='/api/account/choose'){ // install / first-run step
    if(b.mode==='direct'){accounts.chooseDirect();json(res,200,{mode:'direct'});return true;}
    if(b.mode==='account'){await accounts.chooseAccount(b.username,b.password);const id=access.open({user:String(b.username).trim(),admin:true});
     json(res,200,{mode:'account'},{'Set-Cookie':`${BRAND.cookie}=${id}; HttpOnly; SameSite=Strict; Path=/`});return true;}
    throw new LicenseError('Chọn "1 người sử dụng" hoặc "Sử dụng tài khoản đăng nhập".');
   }
   if(path==='/api/account/login'){const who=await accounts.verify(b.username,b.password);const id=access.open(who);
    json(res,200,{signedIn:true},{'Set-Cookie':`${BRAND.cookie}=${id}; HttpOnly; SameSite=Strict; Path=/`});return true;}
   if(path==='/api/account/logout'){access.close(req);json(res,200,{signedIn:false},{'Set-Cookie':BRAND.cookie+'=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/'});return true;}
   if(path==='/api/account/enable'){ // Settings: one user -> accounts
    if(!access.allowed(req))throw new LicenseError('Cần đăng nhập.');
    await accounts.enable(b.username,b.password);const id=access.open({user:String(b.username).trim(),admin:true});
    json(res,200,{mode:'account'},{'Set-Cookie':`${BRAND.cookie}=${id}; HttpOnly; SameSite=Strict; Path=/`});return true;}
   if(path.startsWith('/api/account/users/')){ // administrators manage accounts; no roles beyond the admin flag
    const me=access.current(req);
    if(!me||!me.admin)throw new LicenseError('Cần tài khoản quản trị.');
    if(path==='/api/account/users/add'){json(res,200,await accounts.addAccount(b.username,b.password,{admin:b.admin===true}));return true;}
    if(path==='/api/account/users/remove'){accounts.removeAccount(b.username);access.dropUser(b.username);json(res,200,{removed:true});return true;}
    if(path==='/api/account/users/password'){await accounts.setPassword(b.username,b.password);access.dropUser(b.username);json(res,200,{changed:true});return true;}
    res.writeHead(404);res.end('Not Found');return true;
   }
   if(path==='/api/account/disable'){ // Settings: accounts -> one user, requires an admin's user/password
    if(!access.allowed(req))throw new LicenseError('Cần đăng nhập.');
    await accounts.disable(b.username,b.password);access.clear();json(res,200,{mode:'direct'});return true;}
   res.writeHead(404);res.end('Not Found');return true;
  }catch(error){json(res,error instanceof LicenseError?422:500,{error:error instanceof LicenseError?error.message:'Không xử lý được tài khoản trên máy này.'});return true;}
 }
 if(access.allowed(req))return false;
 if(req.method==='GET'&&(path==='/'||path==='/index.html')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(await readFile(asset('account.html')));return true;}
 if(req.method==='GET'&&['/account.js','/style.css'].includes(path)){
  res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});res.end(await readFile(asset(path.slice(1))));return true;}
 json(res,423,{error:'Cần chọn chế độ hoặc đăng nhập trước khi dùng chức năng làm việc.',login:'/'});return true;
}
