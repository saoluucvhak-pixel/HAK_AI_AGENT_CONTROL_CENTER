// Stable device code: base64url(first 16 bytes of SHA-256("hak-device-v1\n"+osMachineId+"\n"+hardwareSerial)).
// Same recipe as the reference Windows implementation, with equivalent identifiers on Linux/macOS.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {encode,LicenseError} from './protocol.js';
import {BRAND} from './brand.js';

const PLACEHOLDER=/^(?:0+|F+|[0-]+|[F-]+|DEFAULT STRING|TO BE FILLED BY O\.?E\.?M\.?|UNKNOWN|NONE|NOT SPECIFIED|SYSTEM SERIAL NUMBER)$/;
export function normalize(value){
 if(typeof value!=='string'||!value.trim())return null;
 const v=value.trim().toUpperCase();
 return PLACEHOLDER.test(v)?null:v;
}
const run=(file,args)=>{try{return execFileSync(file,args,{encoding:'utf8',timeout:5000,windowsHide:true,stdio:['ignore','pipe','ignore']});}catch{return null;}};
const readText=path=>{try{return readFileSync(path,'utf8');}catch{return null;}};
const psCim=(query)=>{
 const out=run('powershell.exe',['-NoProfile','-NonInteractive','-Command',query]);
 return out?normalize(out.split(/\r?\n/)[0]):null;
};

export const platformSources={
 win32:{
  machine:()=>{
   const out=run('reg.exe',['query','HKLM\\SOFTWARE\\Microsoft\\Cryptography','/v','MachineGuid','/reg:64']);
   const m=out&&out.match(/MachineGuid\s+REG_SZ\s+(\S+)/i);
   return m?normalize(m[1]):null;
  },
  serial:()=>psCim('(Get-CimInstance Win32_BaseBoard).SerialNumber')
   ??psCim('(Get-CimInstance Win32_ComputerSystemProduct).UUID')
   ??psCim('(Get-CimInstance Win32_DiskDrive | Where-Object {$_.Index -eq 0}).SerialNumber')
 },
 linux:{
  machine:()=>normalize(readText('/etc/machine-id')??readText('/var/lib/dbus/machine-id')),
  serial:()=>normalize(readText('/sys/class/dmi/id/board_serial'))??normalize(readText('/sys/class/dmi/id/product_uuid'))
 },
 darwin:{
  machine:()=>{const m=(run('ioreg',['-rd1','-c','IOPlatformExpertDevice'])||'').match(/"IOPlatformUUID" = "([^"]+)"/);return m?normalize(m[1]):null;},
  serial:()=>{const m=(run('ioreg',['-rd1','-c','IOPlatformExpertDevice'])||'').match(/"IOPlatformSerialNumber" = "([^"]+)"/);return m?normalize(m[1]):null;}
 }
};

export function fingerprintFrom(machine,serial){
 const hash=createHash('sha256').update(BRAND.deviceDomain+machine+'\n'+(serial||''),'utf8').digest();
 return encode(hash.subarray(0,16));
}
let cached=null;
export function machineFingerprint(sources=platformSources[process.platform]){
 if(sources===platformSources[process.platform]&&cached)return cached;
 if(!sources)throw new LicenseError('Hệ điều hành này chưa được hỗ trợ cấp phép '+BRAND.name+'.','platform');
 const machine=sources.machine();
 if(!machine)throw new LicenseError('Không đọc được định danh hệ điều hành của máy.','machine');
 const value=fingerprintFrom(machine,sources.serial()||'');
 if(sources===platformSources[process.platform])cached=value;
 return value;
}
