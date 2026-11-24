import './webServiceBrowser';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { KeyRound } from 'lucide-solid';

function mountLoginIcon(): void {
  const button = document.getElementById('browser-login');
  if (button) render(() => createComponent(KeyRound, { size: 18, 'aria-hidden': true }), button);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLoginIcon, { once: true });
else mountLoginIcon();
