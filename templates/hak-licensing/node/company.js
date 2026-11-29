// Company information comes ONLY from the signed license (the encrypted configuration payload). The payload is
// the flat company object used by HAK apps: {TenCty, MST, DiaChi, SDT, ...}. The tax code (MST) identifies the company:
// it is compared at install/update, at password recovery and at every launch against the data kept on this machine.
import {LicenseError} from './protocol.js';

const fail=(message,code)=>{throw new LicenseError(message,code);};
const KNOWN={TenCty:200,DiaChi:300,MST:20,SDT:30};
const EXTRA_KEY=/^[A-Za-z][A-Za-z0-9_]{0,31}$/;

// 10 digits, or 10 digits-3 digits for a branch. Spaces and dots are ignored; compared exactly after normalising.
export function normalizeMst(value){
 const s=String(value??'').replace(/[\s.]/g,'');
 if(!/^\d{10}(-\d{3})?$/.test(s))fail('Mã số thuế không hợp lệ (10 số, hoặc 10 số-3 số cho chi nhánh).','company');
 return s;
}

// Validates and normalises the company object in a license configuration.
// Returns null when the license carries no company information and none is required.
export function companyFromConfig(config,{required=true}={}){
 const has=config&&typeof config==='object'&&!Array.isArray(config)&&(config.TenCty!==undefined||config.MST!==undefined);
 if(!has){
  if(required)fail('Giấy phép không có thông tin công ty (tên công ty, mã số thuế). Cần cấp lại giấy phép có thông tin công ty.','company-missing');
  return null;
 }
 const out={};
 for(const [k,max] of Object.entries(KNOWN)){
  const v=config[k];
  if(v===undefined||v===null||v==='')continue;
  if(typeof v!=='string'||v.length>max)fail('Trường '+k+' của thông tin công ty không hợp lệ.','company');
  out[k]=v.trim();
 }
 if(!out.TenCty)fail('Giấy phép thiếu tên công ty.','company');
 out.MST=normalizeMst(out.MST);
 let extras=0;
 for(const [k,v] of Object.entries(config)){
  if(k in KNOWN)continue;
  if(!EXTRA_KEY.test(k)||typeof v!=='string'||v.length>2000||++extras>20)fail('Trường '+k+' của thông tin công ty không hợp lệ.','company');
  out[k]=v;
 }
 return out;
}

export const describe=c=>`"${c.TenCty||'(không rõ tên)'}" (MST ${c.MST})`;

// Throws a clear reason when `other` (machine binding, or the company stored in the app data) is another company.
export function assertSameCompany(license,other,where){
 if(!other||other.MST===undefined||other.MST===null||other.MST==='')return;
 let mst;
 try{mst=normalizeMst(other.MST);}catch{mst=String(other.MST);}
 if(mst!==license.MST)
  fail(`Thông tin công ty không khớp: giấy phép của ${describe(license)} nhưng ${where} là ${describe({TenCty:other.TenCty,MST:mst})}. Cần cấp phép lại đúng công ty (mã yêu cầu mới).`,'company-mismatch');
}
