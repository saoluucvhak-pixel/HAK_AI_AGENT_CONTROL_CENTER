// Test-only HAK issuer (mirrors HAK-CapPhep.html createSetup) using a throwaway Ed25519 key.
import {createCipheriv,createPublicKey,diffieHellman,generateKeyPairSync,hkdfSync,randomBytes,sign} from 'node:crypto';
import {encode,decode,readRequest} from '../../templates/hak-licensing/node/protocol.js';
export const TEST_COMPANY=Object.freeze({TenCty:'Công ty Thử Nghiệm',MST:'0100109106',DiaChi:'1 Đường Thử, Hà Nội',SDT:'0900000000'});
export function createTestIssuer(){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const jwk=publicKey.export({format:'jwk'});
 return {
  jwk,x:jwk.x,
  response(wire,key=privateKey){return 'HAKA4.'+encode(sign(null,Buffer.from('hak-unlock-v4\n'+wire),key));},
  setup(wire,{config=TEST_COMPANY,issuedAt=Math.floor(Date.now()/1000)-60,expiresAt=Math.floor(Date.now()/1000)+86400,key=privateKey}={}){
   const request=readRequest(wire);
   const eph=generateKeyPairSync('x25519');
   const recipient=createPublicKey({key:{kty:'OKP',crv:'X25519',x:request.key},format:'jwk'});
   const shared=diffieHellman({privateKey:eph.privateKey,publicKey:recipient});
   const ctx=Buffer.from(wire);
   const k=Buffer.from(hkdfSync('sha256',shared,ctx,Buffer.from('hak-company-v4'),32));
   const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',k,iv);c.setAAD(ctx);
   const ct=Buffer.concat([c.update(JSON.stringify(config)),c.final(),c.getAuthTag()]);
   const body=encode(Buffer.from(JSON.stringify({request:wire,issuedAt,expiresAt,ephemeral:encode(Buffer.from(eph.publicKey.export({format:'jwk'}).x,'base64url')),iv:encode(iv),ciphertext:encode(ct)})));
   const signature=encode(sign(null,Buffer.from('hak-setup-v4\n'+body),key));
   return Buffer.from(JSON.stringify({format:'haksetup-ed25519-v4',body,signature}));
  }
 };
}
export {decode};
