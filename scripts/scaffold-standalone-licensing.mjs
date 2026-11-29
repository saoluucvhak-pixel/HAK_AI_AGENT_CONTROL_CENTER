// Generates licensing files (own prefixes, own issuer key flow, own HTML issuer) for a repo OUTSIDE HAK.
// Usage: node scripts/scaffold-standalone-licensing.mjs --name "Tên hiển thị" --id com.vendor.app --out <repo-dir> [--force]
import {writeStandalone} from '../src/standalone-licensing.js';
const args=process.argv.slice(2);
const flag=n=>{const i=args.indexOf(n);return i>=0?args[i+1]:null;};
const name=flag('--name'),id=flag('--id'),out=flag('--out');
if(!name||!id||!out){console.error('Usage: scaffold-standalone-licensing --name <display name> --id <com.vendor.app> --out <dir> [--force]');process.exit(2);}
try{
 const result=await writeStandalone(out,{displayName:name,productId:id},{force:args.includes('--force')});
 console.log(JSON.stringify({productId:result.brand.productId,displayName:result.brand.displayName,files:result.paths,
  next:['Mở tools/'+result.brand.vendor+'-license-issuer.html, tạo khóa, lưu khóa công khai thành src/licensing/issuer-public-key.jwk','Không commit file sao lưu khóa '+result.brand.keyExt]},null,2));
}catch(error){console.error(error.message);process.exit(1);}
