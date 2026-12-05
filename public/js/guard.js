// Carregado de forma síncrona no <head> da index.html: redireciona para o
// login antes de pintar a tela se não houver sessão (US-01) e guarda o
// código de convite (?convite=...) para ser usado depois do login (US-02).
(function () {
  var invite = new URLSearchParams(location.search).get('convite');
  if (invite) sessionStorage.setItem('gc.pendingInvite', invite);
  try {
    var session = JSON.parse(localStorage.getItem('gc.session'));
    if (session && session.access_token) return;
  } catch (e) {
    /* sessão corrompida: segue para o login */
  }
  location.replace('/login');
})();
