// Runs before framework/authentication scripts, so recovery does not depend on
// React or a working connection. Never reload automatically in a loop.
export const bootRecovery = `(()=>{
var timer=setTimeout(function(){
 var lang=document.documentElement?.lang||'pt';
 var msg=({en:['Taking longer than usual','Read the saved calendar or try again.','Read offline','Try again'],es:['El calendario tarda en abrirse','Consulta la copia guardada o inténtalo de nuevo.','Ver sin conexión','Reintentar'],fr:['Le calendrier tarde à s’ouvrir','Consulte la copie enregistrée ou réessaie.','Voir hors ligne','Réessayer']})[lang];
 if(!document.body)return;
 var panel=document.createElement('aside');panel.id='cycling-boot-recovery';panel.setAttribute('role','alert');
 panel.style.cssText='position:fixed;inset:auto 16px 24px;z-index:2147483647;max-width:480px;margin:auto;padding:20px;border:1px solid #666;border-radius:12px;background:#17191d;color:#fff;font:16px system-ui;box-shadow:0 4px 28px #0006';
 var title=document.createElement('strong');title.textContent=msg?.[0]||'A app está a demorar a iniciar';
 var text=document.createElement('p');text.textContent=msg?.[1]||'Podes consultar a cópia guardada neste dispositivo ou tentar novamente.';
 var offline=document.createElement('a');offline.href='/offline.html';offline.textContent=msg?.[2]||'Consultar offline';offline.style.cssText='color:#8ee1b5;margin-right:20px';
 var retry=document.createElement('a');retry.href=location.href;retry.textContent=msg?.[3]||'Tentar novamente';retry.style.color='#fff';
 panel.append(title,text,offline,retry);document.body.append(panel);
},6000);
window.addEventListener('cycling-app-ready',function(){clearTimeout(timer);document.getElementById('cycling-boot-recovery')?.remove();},{once:true});
})();`;
