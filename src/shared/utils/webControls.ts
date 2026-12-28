// uni-app renders buttons and views as custom elements in H5. Keep native fields
// and the undercover page (which handles its own dialogs) out of this shortcut.
function activateControl(event: KeyboardEvent) {
  const el = event.target;
  if (!(el instanceof HTMLElement) || el.closest('.spy-table') || event.defaultPrevented) return;
  if (!['Tab', 'Escape', 'Enter', ' '].includes(event.key)) return;
  if (document.querySelector('uni-modal')) return;
  const dialog = Array.from(document.querySelectorAll<HTMLElement>('[role=dialog]'))
    .reverse().find(node => node.getClientRects().length);
  if (dialog) {
    if (dialog.closest('.spy-table')) return;
    if (event.key === 'Escape') {
      const close = dialog.querySelector<HTMLElement>('[data-dismiss], [aria-label="关闭"], .wx-sheet-close, .dur-btn-cancel, .rules-ok');
      close?.click();
      return;
    }
    const controls = dialog.querySelectorAll<HTMLElement>('[tabindex="0"]:not([disabled]), input, textarea');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!dialog.contains(el) || (event.key === 'Tab' && el === (event.shiftKey ? first : last))) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
      return;
    }
  }
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (!el.matches('uni-view[role=button], uni-text[role=button], uni-button[role=button]')) return;
  event.preventDefault();
  if (!event.repeat && !el.matches('[disabled], [aria-disabled=true]')) el.click();
}

function labelField(event: FocusEvent) {
  const el = event.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  const label = el.closest('uni-input, uni-textarea')?.getAttribute('aria-label');
  if (label) el.setAttribute('aria-label', label);
}

export function bindWebControls() {
  document.addEventListener('keydown', activateControl);
  document.addEventListener('focusin', labelField);
}
