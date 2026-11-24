import { ipcRenderer } from 'electron';
import { serviceLoginForm, type ServiceAccount } from '../shared/serviceLoginForm';

ipcRenderer.on('redeven:service-login-form', (_event, id: string, origin: string, account?: ServiceAccount) => {
  ipcRenderer.send('redeven:service-login-result', id, serviceLoginForm(origin, account));
});

ipcRenderer.once('redeven:service-login-offers', (_event, origin: string) => {
  window.addEventListener('submit', event => {
    if (!event.isTrusted || !navigator.userActivation.isActive || !(event.target instanceof HTMLFormElement) || event.target.method.toLowerCase() !== 'post') return;
    const candidate = serviceLoginForm(origin, undefined, event.target);
    if (candidate && typeof candidate === 'object') ipcRenderer.send('redeven:service-login-submitted', candidate);
  }, true);
});
