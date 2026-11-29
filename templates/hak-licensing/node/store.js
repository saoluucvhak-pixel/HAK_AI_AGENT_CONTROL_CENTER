// Protected local storage. Windows: DPAPI (CurrentUser scope, entropy = product id).
// Linux/macOS: AES-256-GCM sealed with a key derived from the device code and product id, file mode 0600.
// Stored data is never trusted on its own: every launch re-verifies the Ed25519 signatures.
import {execFileSync} from 'node:child_process';
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {BRAND} from './brand.js';

const DPAPI_SCRIPT=`$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;
$p=[Console]::In.ReadToEnd().Trim().Split('|');$e=[Text.Encoding]::UTF8.GetBytes($p[1]);$d=[Convert]::FromBase64String($p[2]);
if($p[0] -eq 'protect'){[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($d,$e,'CurrentUser'))}
else{[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($d,$e,'CurrentUser'))}`;
function dpapi(mode,entropy,buffer){
 const out=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',DPAPI_SCRIPT],
  {input:[mode,entropy,buffer.toString('base64')].join('|'),encoding:'utf8',timeout:15000,windowsHide:true});
 return Buffer.from(out.trim(),'base64');
}
function sealKey(machine,product){return Buffer.from(hkdfSync('sha256',Buffer.from(machine,'utf8'),Buffer.from(product,'utf8'),Buffer.from(BRAND.stateInfo),32));}
function seal(data,machine,product){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',sealKey(machine,product),iv);
 c.setAAD(Buffer.from(product,'utf8'));
 return Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()]);
}
function unseal(blob,machine,product){
 if(blob.length<28)throw new Error('corrupt');
 const d=createDecipheriv('aes-256-gcm',sealKey(machine,product),blob.subarray(0,12));
 d.setAAD(Buffer.from(product,'utf8'));d.setAuthTag(blob.subarray(blob.length-16));
 return Buffer.concat([d.update(blob.subarray(12,blob.length-16)),d.final()]);
}

export function defaultDirectory(storageFolder,env=process.env,platform=process.platform){
 if(env[BRAND.envPrefix+'_DIR'])return env[BRAND.envPrefix+'_DIR'];
 if(platform==='win32')return join(env.LOCALAPPDATA||join(homedir(),'AppData','Local'),BRAND.vendorFolder,storageFolder);
 if(platform==='darwin')return join(homedir(),'Library','Application Support',BRAND.vendorFolder,storageFolder);
 return join(env.XDG_DATA_HOME||join(homedir(),'.local','share'),BRAND.vendorFolder,storageFolder);
}

export function createStore({directory,product,machine,platform=process.platform}){
 const protect=data=>platform==='win32'?dpapi('protect',product,data):seal(data,machine,product);
 const unprotect=data=>platform==='win32'?dpapi('unprotect',product,data):unseal(data,machine,product);
 const file=name=>join(directory,name);
 function write(name,value){
  mkdirSync(directory,{recursive:true,mode:0o700});
  const target=file(name),temp=target+'.'+randomBytes(6).toString('hex')+'.tmp';
  try{writeFileSync(temp,protect(Buffer.from(JSON.stringify(value),'utf8')),{mode:0o600});renameSync(temp,target);try{chmodSync(target,0o600);}catch{}}
  finally{rmSync(temp,{force:true});}
 }
 function read(name){
  const target=file(name);
  if(!existsSync(target))return null;
  try{return JSON.parse(unprotect(readFileSync(target)).toString('utf8'));}catch{return null;}
 }
 const remove=name=>rmSync(file(name),{force:true});
 return {
  saveLicense:v=>write(BRAND.licenseFile,v),readLicense:()=>read(BRAND.licenseFile),clearLicense:()=>remove(BRAND.licenseFile),
  saveAccount:v=>write(BRAND.accountFile,v),readAccount:()=>read(BRAND.accountFile),
  // Company identity bound to this machine's data at install time (from the license).
  saveCompany:v=>write(BRAND.companyFile,v),readCompany:()=>read(BRAND.companyFile),clearCompany:()=>remove(BRAND.companyFile),
  savePending:v=>write(BRAND.pendingFile,v),readPending:()=>read(BRAND.pendingFile),clearPending:()=>remove(BRAND.pendingFile)
 };
}
