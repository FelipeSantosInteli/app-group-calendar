// Tela de login e cadastro (US-01).
import { Auth, getSession, setSession } from './api.js';
import { validateCredentials } from './shared/validation.js';
import { $, setBusy, showFieldErrors } from './ui.js';

const PENDING_INVITE_KEY = 'gc.pendingInvite';

const form = $('#auth-form');
const title = $('#auth-title');
const nameField = $('#field-name');
const submitBtn = $('#submit-btn');
const switchBtn = $('#switch-btn');
const switchText = $('#switch-text');
const alertEl = $('#form-alert');
const successEl = $('#form-success');

let mode = 'login';

// Já logado? Vai direto para o app.
if (getSession()?.access_token) location.replace('/');

// Veio de um link de convite?
const inviteParam = new URLSearchParams(location.search).get('convite');
if (inviteParam) sessionStorage.setItem(PENDING_INVITE_KEY, inviteParam);
if (sessionStorage.getItem(PENDING_INVITE_KEY)) $('#auth-invite').hidden = false;

if (new URLSearchParams(location.search).get('modo') === 'cadastro') setMode('signup');

function setMode(next) {
  mode = next;
  const signup = mode === 'signup';
  title.textContent = signup ? 'Criar conta' : 'Entrar';
  document.title = `${signup ? 'Criar conta' : 'Entrar'} · Calendário de Grupo`;
  nameField.hidden = !signup;
  submitBtn.textContent = signup ? 'Criar conta' : 'Entrar';
  switchText.textContent = signup ? 'Já tem conta?' : 'Não tem conta?';
  switchBtn.textContent = signup ? 'Entrar' : 'Criar conta';
  form.elements.password.autocomplete = signup ? 'new-password' : 'current-password';
  showFieldErrors(form, {});
  showAlert('');
  (signup ? form.elements.name : form.elements.email).focus();
}

function showAlert(message, type = 'error') {
  alertEl.hidden = type !== 'error' || !message;
  successEl.hidden = type !== 'success' || !message;
  (type === 'error' ? alertEl : successEl).textContent = message;
}

switchBtn.addEventListener('click', () => setMode(mode === 'login' ? 'signup' : 'login'));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showAlert('');

  const signup = mode === 'signup';
  const { valid, errors, value } = validateCredentials(
    {
      name: form.elements.name.value,
      email: form.elements.email.value,
      password: form.elements.password.value,
    },
    signup,
  );
  showFieldErrors(form, errors);
  if (!valid) {
    form.querySelector('[aria-invalid]')?.focus();
    return;
  }

  setBusy(submitBtn, true, signup ? 'Criando conta…' : 'Entrando…');
  try {
    const result = signup
      ? await Auth.signup(value.name, value.email, value.password)
      : await Auth.login(value.email, value.password);

    if (result.needsConfirmation) {
      setMode('login');
      form.elements.email.value = value.email;
      showAlert(`${result.message} Depois de confirmar, volte aqui para entrar.`, 'success');
      return;
    }

    setSession(result);
    location.replace('/');
  } catch (err) {
    showFieldErrors(form, err.fields || {});
    showAlert(err.message);
  } finally {
    setBusy(submitBtn, false);
  }
});
