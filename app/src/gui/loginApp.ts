import { invoke } from '@tauri-apps/api/core';
import { createTitleBar } from './components/TitleBar';
import { store } from './store';

const form = document.querySelector<HTMLFormElement>('.login-form')!;
const button = form.querySelector<HTMLButtonElement>('button')!;
const message = form.querySelector<HTMLElement>('.login-error')!;

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  message.textContent = '';
  button.disabled = true;
  button.textContent = 'Menghubungkan…';
  try {
    await invoke('gui_demo_login');
  } catch (error) {
    const reason = String(error);
    message.textContent = reason === 'Demo access is blocked for this device.'
      ? 'Akses demo diblokir untuk perangkat ini.'
      : reason === 'Demo login quota exhausted'
        ? 'Demo sedang sibuk. Coba lagi sebentar.'
        : 'Belum bisa masuk. Periksa koneksi, lalu coba lagi.';
    button.disabled = false;
    button.textContent = 'Masuk Demo';
    button.focus();
  }
});

void store.init().catch(() => {}).finally(() => {
  document.body.prepend(createTitleBar({ windowLabel: 'main', title: 'Kaji' }));
});
