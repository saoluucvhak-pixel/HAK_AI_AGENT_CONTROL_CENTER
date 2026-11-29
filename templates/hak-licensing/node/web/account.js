const $=id=>document.getElementById(id);
const post=(url,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Lỗi '+r.status);return d;});
const run=fn=>async e=>{e.preventDefault();try{await fn();location.reload();}catch(err){$('message').textContent=err.message;}};
fetch('/api/account/status',{cache:'no-store'}).then(r=>r.json()).then(s=>{
 if(s.signedIn){location.reload();return;}
 $(s.mode==='account'?'login':'choose').hidden=false;
});
$('skip').addEventListener('click',run(()=>post('/api/account/choose',{mode:'direct'})));
$('create').addEventListener('submit',run(()=>{
 if($('new-pass').value!==$('new-pass2').value)throw new Error('Mật khẩu nhập lại không khớp.');
 return post('/api/account/choose',{mode:'account',username:$('new-user').value,password:$('new-pass').value});
}));
$('signin').addEventListener('submit',run(()=>post('/api/account/login',{username:$('user').value,password:$('pass').value})));
