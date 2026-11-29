import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {LicenseError} from './protocol.js';
import {BRAND} from './brand.js';

const REVERIFY_MS=30000;
// Activation page assets live next to this file's web/ folder (templates) or ../../web (scaffolded target).
const asset=name=>fileURLToPath(new URL(process.env[BRAND.envPrefix+'_WEB_DIR']?'file://'+process.env[BRAND.envPrefix+'_WEB_DIR'].replace(/\/?$/,'/')+name:'../../web/'+name,import.meta.url));

// Cached verification: full Ed25519/AES re-check at start and every 30s, plus an exact expiry check per request.
export function createLicenseGuard(gate,{enforce=true,now=()=>Date.now()}={}){
 let result=null,at=0;
 function ok(){
  if(!enforce)return true;
  const t=now();
  if(!result||t-at>REVERIFY_MS||(result.ok&&result.expiresAt*1000<=t)){result=gate.check();at=t;}
  return result.ok;
 }
 return {ok,enforce,invalidate(){result=null;}};
}

// Only requests addressed to the expected local origin are served (blocks DNS rebinding from other sites).
export function hostOk(req,origin){try{return req.headers.host===new URL(origin).host;}catch{return false;}}
const json=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));};
async function body(req,limit=40000){
 let n=0;const parts=[];
 for await(const part of req){n+=part.length;if(n>limit)throw new LicenseError('Dữ liệu gửi lên quá lớn.');parts.push(part);}
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw new LicenseError('Dữ liệu gửi lên không hợp lệ.');}
}

// Returns true when the request was fully handled (license API, activation page, or lock response).
export async function handleLicenseRoute(req,res,path,{gate,guard,origin}){
 if((path.startsWith('/api/license/')||path==='/'||path==='/index.html'||path==='/activate.js')&&!hostOk(req,origin)&&(path.startsWith('/api/license/')||!guard.ok())){json(res,403,{error:'Host không hợp lệ.'});return true;}
 if(path.startsWith('/api/license/')){
  if(path==='/api/license/status'&&req.method==='GET'){guard.invalidate();json(res,200,gate.status());return true;}
  if(req.method==='POST'&&['/api/license/request','/api/license/activate'].includes(path)){
   if(req.headers.origin!==origin){json(res,403,{error:'Chỉ nhận yêu cầu từ giao diện cục bộ.'});return true;}
   try{
    if(path==='/api/license/request'){json(res,200,gate.beginActivation());return true;}
    const data=await body(req);
    if(!data||typeof data!=='object'||typeof data.response!=='string'||typeof data.file!=='string')throw new LicenseError(`Cần cả mã phản hồi ${BRAND.responsePrefix.replace(/\.$/,'')} và file ${BRAND.fileExt}.`);
    const result=gate.complete({response:data.response,file:Buffer.from(data.file,'base64'),mode:data.mode});
    guard.invalidate();
    json(res,200,{activated:true,...result});
   }catch(error){
    json(res,error instanceof LicenseError?422:500,{error:error instanceof LicenseError?error.message:'Không hoàn tất được kích hoạt trên máy này.'});
   }
   return true;
  }
  res.writeHead(405);res.end('Method Not Allowed');return true;
 }
 if(path==='/api/health')return false;
 if(guard.ok())return false;
 if(req.method==='GET'&&(path==='/'||path==='/index.html')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(await readFile(asset('activate.html')));return true;}
 if(req.method==='GET'&&['/activate.js','/style.css'].includes(path)){
  res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});
  res.end(await readFile(asset(path.slice(1))));return true;
 }
 json(res,423,{error:`Cần kích hoạt giấy phép ${BRAND.name} trước khi dùng chức năng làm việc.`,activation:'/'});
 return true;
}
