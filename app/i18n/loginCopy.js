const copy={
    google:['Continuar com Google','Continue with Google','Continuar con Google','Continuer avec Google'],
    remember:['Manter sessão iniciada neste dispositivo','Stay signed in on this device','Mantener la sesión en este dispositivo','Rester connecté sur cet appareil'],
    calendar:['Ligar também o Google Calendar','Also connect Google Calendar','Conectar también Google Calendar','Connecter aussi Google Agenda'],
    send:['Receber código por email','Email me a code','Recibir código por correo','Recevoir un code par e-mail'],
    enter:['Introduz o código de 6 dígitos enviado por email. É válido durante 10 minutos.','Enter the six-digit code sent to your email. It expires in 10 minutes.','Introduce el código de seis dígitos enviado por correo. Caduca en 10 minutos.','Saisis le code à six chiffres envoyé par e-mail. Il expire dans 10 minutes.'],
    change:['Alterar email ou reenviar','Change email or resend','Cambiar correo o reenviar','Modifier l’adresse ou renvoyer'],
    help:['Usavas uma palavra-passe? Pede um código com o mesmo email.','Used a password? Request a code with the same email.','¿Usabas contraseña? Pide un código con el mismo correo.','Tu utilisais un mot de passe ? Demande un code avec le même e-mail.'],
    failure:['Não foi possível concluir. Confirma os dados e tenta novamente.','Could not complete the request. Check the details and try again.','No se pudo completar. Comprueba los datos e inténtalo de nuevo.','Échec de la demande. Vérifie les informations et réessaie.'],
    googleError:['Não foi possível entrar com Google. Podes usar o código por email.','Google sign-in failed. You can use an email code.','Error al iniciar sesión con Google. Puedes usar el código por correo.','Connexion Google impossible. Utilise le code par e-mail.'],
    limited:['Demasiadas tentativas. Aguarda um minuto.','Too many attempts. Wait a minute.','Demasiados intentos. Espera un minuto.','Trop de tentatives. Patiente une minute.'],
    logout:['Terminar sessão','Sign out','Cerrar sesión','Déconnexion'],
    devices:['Sessões ativas','Active sessions','Sesiones activas','Sessions actives'],
    current:['Esta sessão','This session','Esta sesión','Cette session'],
    revoke:['Terminar','Sign out','Cerrar','Déconnecter'],
    close:['Fechar','Close','Cerrar','Fermer'],
    fresh:['Confirma a tua identidade para administrar o site.','Confirm your identity to manage the site.','Confirma tu identidad para administrar el sitio.','Confirme ton identité pour gérer le site.'],
    or:['ou','or','o','ou'],
};
export function loginText(language,key){
    return copy[key]?.[({pt:0,en:1,es:2,fr:3})[language]??0]||key;
}
