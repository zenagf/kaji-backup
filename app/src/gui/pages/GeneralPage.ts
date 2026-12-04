import { version } from '../../../package.json';
import { t } from '../i18n';
import { store } from '../store';
import {dispatchRuntime,onRuntimeUpdate} from '../ipc';
import {showAboutModal} from '../components/Modal';
import type {RuntimeSnapshot} from '../../../shared/runtime';

export function renderGeneralPage(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'settings-content';
  const settings = store.settings;
  container.innerHTML = `
    <div class="settings-page-header">
      <div class="header-icon-box"><i class="ri-settings-3-line" aria-hidden="true"></i></div>
      <div class="header-text-group"><h2 class="header-title">${t("General")}</h2></div>
    </div>
    <div class="kaji-card"><div class="settings-row">
      <div class="settings-row-info"><div class="settings-row-icon"><i class="ri-translate-2" aria-hidden="true"></i></div><label for="gen-language-select">${t("App language")}</label></div>
      <select class="kaji-select" id="gen-language-select">
        <option value="English (US)" ${settings.language !== 'Bahasa Indonesia' ? 'selected' : ''}>English (US)</option>
        <option value="Bahasa Indonesia" ${settings.language === 'Bahasa Indonesia' ? 'selected' : ''}>Bahasa Indonesia</option>
      </select>
    </div></div>
    <div class="kaji-card"><div class="kaji-card-title">${t("Startup")}</div><div class="settings-row">
      <div class="settings-row-info"><div class="settings-row-icon"><i class="ri-window-line" aria-hidden="true"></i></div><label for="gen-startup-select">${t("Open on launch")}</label></div>
      <select class="kaji-select" id="gen-startup-select">
        <option value="composer" ${settings.startup_open === 'composer' ? 'selected' : ''}>Composer</option>
        <option value="mainWindow" ${settings.startup_open === 'mainWindow' ? 'selected' : ''}>${t("Main window")}</option>
      </select>
    </div></div>
    <div class="kaji-card">
      <div class="kaji-card-title">${t("Input now")}</div>
      <div class="settings-row">
        <div class="settings-row-info"><div class="settings-row-icon"><i class="ri-cursor-line" aria-hidden="true"></i></div><span>${t("Head control")}</span></div>
        <div class="general-input-actions"><span data-head-status>${t("Checking…")}</span><button class="btn-secondary" type="button" data-head-toggle aria-label="${t("Start head control")}" disabled>${t("Start")}</button></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-info"><div class="settings-row-icon"><i class="ri-mic-line" aria-hidden="true"></i></div><span>${t("Voice input")}</span></div>
        <div class="general-input-actions"><span data-voice-status>${t("Checking…")}</span><button class="btn-secondary" type="button" data-voice-toggle aria-label="${t("Start voice input")}" disabled>${t("Start")}</button></div>
      </div>
    </div>
    <p class="settings-row-desc" data-input-error role="alert" hidden></p>
    <div class="kaji-card"><div class="settings-row">
      <div><div class="settings-row-label">Kaji Desktop</div><div class="settings-row-desc">${t("Version {version} · Windows", { version })}</div></div>
      <button class="btn-secondary" type="button" data-about>${t("About Kaji")}</button>
    </div></div>`;
  container.querySelector<HTMLSelectElement>('#gen-language-select')!.onchange = event => {
    store.setDraftField('language', (event.currentTarget as HTMLSelectElement).value);
    document.querySelector<HTMLButtonElement>('#gen-language-select + .dropdown-trigger')?.focus();
  };
  container.querySelector<HTMLSelectElement>('#gen-startup-select')!.onchange = event => {
    store.setDraftField('startup_open', (event.currentTarget as HTMLSelectElement).value as 'composer' | 'mainWindow');
  };
  container.querySelector<HTMLButtonElement>('[data-about]')!.onclick=showAboutModal;
  const head=container.querySelector<HTMLButtonElement>('[data-head-toggle]')!;
  const voice=container.querySelector<HTMLButtonElement>('[data-voice-toggle]')!;
  const error=container.querySelector<HTMLElement>('[data-input-error]')!;
  let current:RuntimeSnapshot|null=null,active=true;
  const update=(snapshot:RuntimeSnapshot)=>{
    if(!active || current && snapshot.revision<=current.revision)return;
    current=snapshot;
    for(const [button,enabled,label] of [[head,snapshot.head.enabled,'head control'],[voice,snapshot.voice.enabled,'voice input']] as const){
      button.disabled=false;button.textContent=enabled?t('Stop'):t('Start');
      button.setAttribute('aria-label',t(`${enabled?'Stop':'Start'} ${label}`));button.setAttribute('aria-pressed',String(enabled));
    }
    container.querySelector('[data-head-status]')!.textContent=snapshot.head.enabled?(snapshot.head.phase==='initializing'?t('Starting…'):t('On')):t('Off');
    container.querySelector('[data-voice-status]')!.textContent=snapshot.voice.enabled?(snapshot.voice.phase==='wake'?t('Waiting for wake phrase'):snapshot.voice.phase==='listening'?t('Listening…'):t('On')):t('Off');
  };
  const toggle=async(type:'head'|'listen',button:HTMLButtonElement)=>{
    if(!current)return;
    button.disabled=true;error.hidden=true;
    try{update(await dispatchRuntime({type,enabled:!(type==='head'?current.head.enabled:current.voice.enabled)}));}
    catch(reason){error.textContent=reason instanceof Error?reason.message:t('Could not change input state.');error.hidden=false;button.disabled=false;}
  };
  head.onclick=()=>{void toggle('head',head);};voice.onclick=()=>{void toggle('listen',voice);};
  const unlisten=onRuntimeUpdate(update,()=>{
    container.querySelector('[data-head-status]')!.textContent=t('Unavailable');
    container.querySelector('[data-voice-status]')!.textContent=t('Unavailable');
  });
  const observer=new MutationObserver(()=>{if(!container.isConnected){active=false;unlisten();observer.disconnect();}});
  observer.observe(document.getElementById('app')!,{childList:true,subtree:true});
  return container;
}
