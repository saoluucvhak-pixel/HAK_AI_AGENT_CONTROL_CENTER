const $=id=>document.getElementById(id);
const post=(url,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Lỗi '+r.status);return d;});
const run=fn=>async e=>{e.preventDefault();try{await fn();location.reload();}catch(err){$('message').textContent=err.message;}};
fetch('/api/account/status',{cache:'no-store'}).then(r=>r.json()).then(s=>{
 if(s.signedIn){location.reload();return;}
 $(s.mode==='account'?'login':'choose').hidden=false;
 if(s.mode==='account')$('recover').hidden=false;
});
$('skip').addEventListener('click',run(()=>post('/api/account/choose',{mode:'direct'})));
$('create').addEventListener('submit',run(()=>{
 if($('new-pass').value!==$('new-pass2').value)throw new Error('Mật khẩu nhập lại không khớp.');
 return post('/api/account/choose',{mode:'account',username:$('new-user').value,password:$('new-pass').value});
}));
$('signin').addEventListener('submit',run(()=>post('/api/account/login',{username:$('user').value,password:$('pass').value})));

// Password recovery by license: each step unlocks only after the previous one succeeded.
let rcToken=null;
const rcMsg=t=>{$('rc-message').textContent=t;};
const rcStep=async fn=>{try{await fn();}catch(e){rcMsg(e.message);}};
$('rc-start').addEventListener('click',()=>rcStep(async()=>{
 const d=await post('/api/account/recover/start');
 $('rc-request').value=d.request;$('rc-copy').disabled=false;$('rc-response').disabled=false;$('rc-check').disabled=false;
 $('rc-file').disabled=true;rcToken=null;rcMsg('Gửi mã yêu cầu cho nhà phát hành và giữ cửa sổ này mở.');}));
$('rc-copy').addEventListener('click',()=>rcStep(async()=>{await navigator.clipboard.writeText($('rc-request').value);rcMsg('Đã sao chép mã.');}));
$('rc-check').addEventListener('click',()=>rcStep(async()=>{
 await post('/api/account/recover/response',{response:$('rc-response').value});
 $('rc-file').disabled=false;rcMsg('Mã phản hồi hợp lệ. Chọn file cấp phép.');}));
$('rc-file').addEventListener('change',()=>rcStep(async()=>{
 const f=$('rc-file').files[0];if(!f||f.size>32768)throw new Error('File phải không quá 32 KB.');
 const bytes=new Uint8Array(await f.arrayBuffer());let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
 rcToken=(await post('/api/account/recover/file',{file:btoa(bin)})).token;
 const list=await post('/api/account/recover/admins',{token:rcToken});
 $('rc-user').replaceChildren(...list.admins.map(n=>Object.assign(document.createElement('option'),{value:n,textContent:n})));
 for(const id of ['rc-user','rc-pass','rc-pass2','rc-reset'])$(id).disabled=false;
 rcMsg('File hợp lệ. Đặt mật khẩu mới trong 10 phút.');}));
$('rc-form').addEventListener('submit',e=>{e.preventDefault();rcStep(async()=>{
 await post('/api/account/recover/reset',{token:rcToken,user:$('rc-user').value,newPassword:$('rc-pass').value,confirm:$('rc-pass2').value});
 rcMsg('Đã đặt mật khẩu mới. Đăng nhập lại.');setTimeout(()=>location.reload(),800);});});
