import { t } from '../i18n';
import type { RuntimeSnapshot, ServiceCapability, ServiceCapabilities } from '../../../shared/runtime';
import { dispatchRuntime, onRuntimeUpdate } from '../ipc';
import { LANGUAGE_OPTIONS } from '../types';
import { store } from '../store';
import { GATEWAY_MODEL } from '../../../shared/models';

type ServiceKey = keyof ServiceCapabilities;
const services: { key: ServiceKey; label: string }[] = [
  { key: 'reasoning', label: 'Reasoning' },
  { key: 'vision', label: 'Screen understanding' },
  { key: 'stt', label: 'Speech to text' },
  { key: 'tts', label: 'Spoken feedback' },
  { key: 'titles', label: 'Conversation titles' },
];

function renderServices(container: HTMLElement, snapshot: RuntimeSnapshot | null, failed = false): void {
  const view = container.querySelector<HTMLElement>('#ai-service-state')!;
  if (failed) {
    view.innerHTML = `<p class="service-state" role="alert">${t("Could not check service availability.")}</p>`;
    return;
  }
  if (!snapshot?.services) {
    view.innerHTML = `<p class="service-state" role="status">${t("Service availability is unavailable.")}</p>`;
    return;
  }
  const reason = snapshot.services.reasoning.reason;
  if (reason?.includes('gateway credential') && Object.values(snapshot.services).every(service => !service.available && service.reason === reason)) {
    view.innerHTML = `<p class="service-state" role="status">${t("AI services aren’t connected for this Windows account.")}</p>`;
    return;
  }
  const list = document.createElement('dl');
  list.className = 'service-list';
  for (const item of services) {
    const capability = snapshot.services[item.key] as ServiceCapability;
    const row = document.createElement('div'); row.className = `service-row ${capability.available ? 'available' : 'unavailable'}`;
    const name = document.createElement('dt'); name.textContent = t(item.label);
    const detail = document.createElement('dd');
    const state = document.createElement('span'); state.className = 'service-value';
    state.textContent = capability.available
      ? (item.key === 'reasoning' || item.key === 'vision' ? GATEWAY_MODEL.label : capability.model)
      : capability.reason || t('Unavailable');
    detail.append(state);
    if (capability.remaining !== undefined) {
      const quota = document.createElement('span'); quota.className = 'service-quota'; quota.textContent = capability.available ? t('Demo allowance') : t('Unavailable');
      detail.append(quota);
    }
    row.append(name, detail); list.append(row);
  }
  view.replaceChildren(list);
}

export function renderAiModelsPage(): HTMLElement {
  void dispatchRuntime({ type: 'services.refresh' }).catch(() => {});
  const container = document.createElement('div');
  container.className = 'settings-content';
  const settings = store.settings;
  container.innerHTML = `
    <div class="settings-page-header">
      <div class="header-icon-box"><i class="ri-stack-line" aria-hidden="true"></i></div>
      <div class="header-text-group"><h2 class="header-title">${t("AI & Models")}</h2></div>
    </div>
    <div class="kaji-card"><div class="settings-row">
      <div class="settings-row-info"><div class="settings-row-icon"><i class="ri-stack-line" aria-hidden="true"></i></div><span>${t("Model")}</span></div>
      <span class="service-value">${GATEWAY_MODEL.label}</span>
    </div></div>
    <div class="kaji-card service-card">
      <div class="kaji-card-title">${t("Services")}</div>
      <div id="ai-service-state" aria-live="polite"><p class="service-state" role="status">${t("Checking service availability…")}</p></div>
    </div>
    <div class="kaji-card">
      <div class="settings-row">
        <div class="settings-row-info">
          <div class="settings-row-icon"><i class="ri-chat-1-line" aria-hidden="true"></i></div>
          <div class="settings-row-text"><div class="settings-row-label">${t("Response language")}</div></div>
        </div>
        <select class="kaji-select" id="ai-response-language" aria-label="${t("Response language")}">
          ${LANGUAGE_OPTIONS.map((language) => `<option value="${language}" ${settings.response_language === language ? 'selected' : ''}>${t(language)}</option>`).join('')}
        </select>
      </div>
    </div>`;
  container.querySelector<HTMLSelectElement>('#ai-response-language')!.onchange = (event) => {
    store.setDraftField('response_language', (event.currentTarget as HTMLSelectElement).value);
  };
  let active = true;
  let revision = -1;
  const update = (snapshot: RuntimeSnapshot) => {
    if (!active || snapshot.revision <= revision) return;
    revision = snapshot.revision;
    renderServices(container, snapshot);
  };
  const unlisten = onRuntimeUpdate(update, () => { if (active) renderServices(container, null, true); });
  const observer = new MutationObserver(() => {
    if (!container.isConnected) { active = false; unlisten(); observer.disconnect(); }
  });
  observer.observe(document.getElementById('app')!, { childList: true, subtree: true });
  return container;
}
