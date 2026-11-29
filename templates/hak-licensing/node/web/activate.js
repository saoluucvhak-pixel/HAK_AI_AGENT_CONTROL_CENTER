const $=id=>document.getElementById(id);
const post=(url,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Lỗi '+r.status);return d;});
async function newRequest(){
 try{const d=await post('/api/license/request');$('request').value=d.request;$('app-name').textContent=d.displayName;document.title='Kích hoạt '+d.displayName;}
 catch(e){$('message').textContent=e.message;}
}
(async()=>{
 const s=await fetch('/api/license/status',{cache:'no-store'}).then(r=>r.json());
 $('app-name').textContent=s.displayName;
 if(s.activated){location.reload();return;}
 $('lock-reason').textContent=s.reason?'Trạng thái: '+s.reason:'';
 if(!s.requireCompany)$('mode-box').hidden=true;
 if(s.boundCompany)$('company-info').textContent='Dữ liệu trên máy: '+s.boundCompany.TenCty+' (MST '+s.boundCompany.MST+').';
 await newRequest();
})();
$('renew').addEventListener('click',newRequest);
$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('request').value);$('message').textContent='Đã sao chép mã yêu cầu.';}catch{$('request').select();$('message').textContent='Hãy nhấn Ctrl+C để sao chép.';}});
$('activate').addEventListener('submit',async e=>{
 e.preventDefault();
 const f=$('file').files[0];
 if(!f||f.size>32768){$('message').textContent='Chọn file .haksetup do HAK cấp.';return;}
 const bytes=new Uint8Array(await f.arrayBuffer());let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
 try{await post('/api/license/activate',{response:$('response').value,file:btoa(bin),mode:(document.querySelector('input[name=mode]:checked')||{}).value});location.reload();}
 catch(err){$('message').textContent=err.message;}
});
