// HAK offline licensing protocol v4 (reference: HAK_BAOCAONGAY desktop-app/licensing/LicenseProtocol.cs).
// Uses only node:crypto (Ed25519, X25519, HKDF-SHA256, AES-256-GCM).
import {createPrivateKey,createPublicKey,diffieHellman,generateKeyPairSync,hkdfSync,randomBytes,verify,createDecipheriv} from 'node:crypto';

import {BRAND} from './brand.js';
export const FILE_FORMAT=BRAND.fileFormat;
export const REQUEST_PREFIX=BRAND.requestPrefix;
export const RESPONSE_PREFIX=BRAND.responsePrefix;
const SETUP_DOMAIN=BRAND.setupDomain;
const UNLOCK_DOMAIN=BRAND.unlockDomain;
const HKDF_INFO=BRAND.hkdfInfo;
const N=BRAND.name;
const MAX_FILE_BYTES=32768;

export class LicenseError extends Error{constructor(message,code='invalid'){super(message);this.name='LicenseError';this.code=code;}}
const fail=(message,code)=>{throw new LicenseError(message,code);};

export const encode=bytes=>Buffer.from(bytes).toString('base64url');
// Strict Base64URL: no padding, only URL-safe alphabet, canonical re-encoding, optional exact length.
export function decode(text,length=0){
 if(typeof text!=='string'||!/^[A-Za-z0-9_-]+$/.test(text))fail(`Dữ liệu cấp phép ${N} không hợp lệ.`);
 const bytes=Buffer.from(text,'base64url');
 if((length&&bytes.length!==length)||bytes.toString('base64url')!==text)fail(`Dữ liệu cấp phép ${N} không hợp lệ.`);
 return bytes;
}
const utf8=text=>Buffer.from(text,'utf8');
function strictUtf8(bytes){
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return fail(`Dữ liệu cấp phép ${N} không hợp lệ.`);}
}
function parseJson(text){
 try{const value=JSON.parse(text);return value;}catch{return fail(`Dữ liệu cấp phép ${N} không hợp lệ.`);}
}

export function issuerFromJwk(jwk){
 if(!jwk||jwk.kty!=='OKP'||jwk.crv!=='Ed25519')fail(`Khóa công khai ${N} không hợp lệ.`);
 decode(jwk.x,32);
 return jwk.x;
}
function ed25519Key(issuerX){
 return createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:issuerX},format:'jwk'});
}
function verifySignature(issuerX,message,signature){
 const ok=verify(null,utf8(message),ed25519Key(issuerX),signature);
 if(!ok)fail(`Phản hồi thiếu chữ ký hợp lệ của ${N} hoặc đã bị sửa.`,'signature');
}

// New activation session: fresh 16-byte nonce and fresh X25519 pair. The secret never leaves this machine.
export function newSession({product,machine}){
 const {privateKey}=generateKeyPairSync('x25519');
 const jwk=privateKey.export({format:'jwk'});
 const request={product,machine,nonce:encode(randomBytes(16)),key:jwk.x};
 return {wire:REQUEST_PREFIX+encode(utf8(JSON.stringify(request))),secret:jwk.d};
}

export function readRequest(wire){
 if(typeof wire!=='string'||wire.length>1024||!wire.startsWith(REQUEST_PREFIX))fail(`Mã yêu cầu ${N} không hợp lệ.`);
 const request=parseJson(strictUtf8(decode(wire.slice(REQUEST_PREFIX.length))));
 if(!request||typeof request!=='object'||typeof request.product!=='string'||typeof request.machine!=='string')fail(`Mã yêu cầu ${N} không hợp lệ.`);
 decode(request.nonce,16);decode(request.key,32);decode(request.machine,16);
 return request;
}

// The "HAKA4." unlock code: Ed25519 over UTF-8("hak-unlock-v4\n" + full HAK4. request).
export function verifyResponse(response,issuerX,session){
 if(typeof response!=='string'||!response.startsWith(RESPONSE_PREFIX))fail(`Dán mã phản hồi ${BRAND.responsePrefix.replace(/\.$/,'')} do ${N} cấp.`);
 verifySignature(issuerX,UNLOCK_DOMAIN+session.wire,decode(response.slice(RESPONSE_PREFIX.length),64));
}

// Verifies and opens a .haksetup file. Returns {config,issuedAt,expiresAt}. Throws LicenseError otherwise.
export function openSetup(file,{issuer,session,machine,product,now=Math.floor(Date.now()/1000)}){
 if(!Buffer.isBuffer(file)&&!(file instanceof Uint8Array))fail(`Chọn file ${BRAND.fileExt} do ${N} cấp cho bản này.`);
 if(file.length<=0||file.length>MAX_FILE_BYTES)fail(`Chọn file ${BRAND.fileExt} do ${N} cấp cho bản này.`);
 const envelope=parseJson(strictUtf8(file));
 if(!envelope||envelope.format!==FILE_FORMAT||typeof envelope.body!=='string'||!envelope.body)fail(`Chọn file ${BRAND.fileExt} do ${N} cấp cho bản này.`);
 verifySignature(issuer,SETUP_DOMAIN+envelope.body,decode(envelope.signature,64));
 const setup=parseJson(strictUtf8(decode(envelope.body)));
 if(!setup||typeof setup!=='object'||setup.request!==session.wire)fail('File phản hồi thuộc mã yêu cầu khác.','request');
 const request=readRequest(session.wire);
 if(request.product!==product||request.machine!==machine)fail('Giấy phép thuộc ứng dụng hoặc thiết bị khác.','device');
 if(!Number.isSafeInteger(setup.issuedAt)||!Number.isSafeInteger(setup.expiresAt)||setup.issuedAt>now||setup.expiresAt<=now||setup.expiresAt<=setup.issuedAt)
  fail('Giấy phép đã hết hạn hoặc chưa có hiệu lực.','expired');
 const privateKey=createPrivateKey({key:{kty:'OKP',crv:'X25519',d:session.secret,x:request.key},format:'jwk'});
 if(createPublicKey(privateKey).export({format:'jwk'}).x!==request.key)fail('Thông tin kích hoạt trên máy không hợp lệ.');
 const peer=createPublicKey({key:{kty:'OKP',crv:'X25519',x:encode(decode(setup.ephemeral,32))},format:'jwk'});
 const shared=diffieHellman({privateKey,publicKey:peer});
 const context=utf8(session.wire);
 const key=Buffer.from(hkdfSync('sha256',shared,context,utf8(HKDF_INFO),32));
 try{
  const encrypted=decode(setup.ciphertext);
  if(encrypted.length<16)fail('File phản hồi thiếu cấu hình mã hóa.');
  const decipher=createDecipheriv('aes-256-gcm',key,decode(setup.iv,12),{authTagLength:16});
  decipher.setAAD(context);
  decipher.setAuthTag(encrypted.subarray(encrypted.length-16));
  let plain;
  try{plain=Buffer.concat([decipher.update(encrypted.subarray(0,encrypted.length-16)),decipher.final()]);}
  catch{fail(`Phản hồi thiếu chữ ký hợp lệ của ${N} hoặc đã bị sửa.`,'decrypt');}
  const config=parseJson(strictUtf8(plain));
  // Activation-only app: accept the configuration payload {} (any plain JSON object is tolerated, none is used).
  if(config===null||typeof config!=='object'||Array.isArray(config))fail(`Cấu hình trong file ${N} không hợp lệ.`);
  return {config,issuedAt:setup.issuedAt,expiresAt:setup.expiresAt};
 }finally{key.fill(0);shared.fill(0);}
}
