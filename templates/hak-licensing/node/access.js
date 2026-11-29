// HTTP layer for the account mode. Use AFTER the license gate: license first, then account choice/login.
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {LicenseError} from './protocol.js';
import {BRAND} from './brand.js';

const SESSION_MS=12*3600*1000;
const asset=name=>fileURLToPath(new URL(process.env[BRAND.envPrefix+'_WEB_DIR']?'file://'+process.env[BRAND.envPrefix+'_WEB_DIR'].replace(/\/?$/,'/')+name:'../../web/'+name,import.meta.url));
const json=(res,status,body,headers={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(body));};
async function readBody(req,limit=8000){let n=0;const parts=[];for await(const p of req){n+=p.length;if(n>limit)throw new LicenseError('Dữ liệu gửi lên quá lớn.');parts.push(p);}return JSON.parse(Buffer.concat(parts).toString('utf8')||'{}');}

export function createAccessControl(accounts,{enforce=true,now=()=>Date.now(),recovery=null}={}){
 const sessions=new Map();
 const cookieOf=req=>(String(req.headers.cookie||'').match(new RegExp('(?:^|;\\s*)'+BRAND.cookie+'=([A-Za-z0-9_-]{43})'))||[])[1];
 function open(){const id=randomBytes(32).toString('base64url');sessions.set(id,now()+SESSION_MS);return id;}
 function allowed(req){
  if(!enforce)return true;
  const mode=accounts.mode();
  if(mode==='direct')return true;
  if(mode!=='account')return false;
  const id=cookieOf(req),exp=id&&sessions.get(id);
  if(exp&&exp>now())return true;
  if(id)sessions.delete(id);
  return false;
 }
 return {allowed,open,close:req=>sessions.delete(cookieOf(req)),clear:()=>sessions.clear(),accounts,recovery};
}

// Returns true when the request was answered here (account API, choose/login page, or 423 lock).
export async function handleAccessRoute(req,res,path,{access,origin}){
 const accounts=access.accounts;
 if(path==='/api/account/status'&&req.method==='GET'){
  json(res,200,{mode:accounts.mode(),signedIn:access.allowed(req)});return true;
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
    if(path==='/api/account/recover/reset'){json(res,200,await flow.reset(b));return true;}
    res.writeHead(404);res.end('Not Found');return true;
   }
   if(path==='/api/account/choose'){ // install / first-run step
    if(b.mode==='direct'){accounts.chooseDirect();json(res,200,{mode:'direct'});return true;}
    if(b.mode==='account'){await accounts.chooseAccount(b.username,b.password);const id=access.open();
     json(res,200,{mode:'account'},{'Set-Cookie':`${BRAND.cookie}=${id}; HttpOnly; SameSite=Strict; Path=/`});return true;}
    throw new LicenseError('Chọn "1 người sử dụng" hoặc "Sử dụng tài khoản đăng nhập".');
   }
   if(path==='/api/account/login'){await accounts.verify(b.username,b.password);const id=access.open();
    json(res,200,{signedIn:true},{'Set-Cookie':`${BRAND.cookie}=${id}; HttpOnly; SameSite=Strict; Path=/`});return true;}
   if(path==='/api/account/logout'){access.close(req);json(res,200,{signedIn:false},{'Set-Cookie':BRAND.cookie+'=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/'});return true;}
   if(path==='/api/account/enable'){ // Settings: one user -> accounts
    if(!access.allowed(req))throw new LicenseError('Cần đăng nhập.');
    await accounts.enable(b.username,b.password);const id=access.open();
    json(res,200,{mode:'account'},{'Set-Cookie':`${BRAND.cookie}=${id}; HttpOnly; SameSite=Strict; Path=/`});return true;}
   if(path==='/api/account/disable'){ // Settings: accounts -> one user, requires user/password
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
