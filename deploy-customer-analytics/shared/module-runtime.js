(function moduleRuntime(global) {
  'use strict';

  function element(tag, options = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(options)) {
      if (key === 'className') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value !== undefined && value !== null) node.setAttribute(key, String(value));
    }
    for (const child of children) node.append(child);
    return node;
  }

  function notify(message, type = 'info') {
    const region = document.getElementById('notifications');
    if (!region) return;
    const item = element('div', { className: `notice notice--${type}`, role: type === 'error' ? 'alert' : 'status', text: message });
    region.append(item);
    setTimeout(() => item.remove(), 5000);
  }

  async function requireStaff({ roles } = {}) {
    const cloud = global.NashtyCloud;
    if (!cloud?.enabled) throw new Error('Supabase configuration is required');
    const { data: auth } = await cloud.client.auth.getSession();
    if (!auth.session) {
      global.location.assign('/');
      throw new Error('Terminal login is required');
    }
    const rememberedRole = sessionStorage.getItem('nashty_staff_role');
    if (cloud.hasStaffSession() && (!roles || roles.includes(rememberedRole))) return rememberedRole;

    const overlay = element('div', { className: 'auth-overlay' });
    const form = element('form', { className: 'auth-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'module-staff-title', style: 'position:relative;padding-top:38px' });
    const close = element('button', {
      type: 'button',
      'aria-label': 'Tutup verifikasi staff',
      text: 'x',
      style: 'position:absolute;top:14px;right:14px;width:32px;height:32px;border-radius:8px;background:#20242c;color:#d8d9df;border:1px solid #343b46;display:grid;place-items:center;cursor:pointer;font-size:20px;line-height:1;padding:0',
    });
    form.append(
      close,
      element('p', { className: 'eyebrow', text: 'SECURE ACCESS' }),
      element('h1', { id: 'module-staff-title', text: 'Staff verification' }),
      element('p', { className: 'muted', text: 'Choose your profile and enter your PIN.' }),
    );
    const select = element('select', { required: 'required', 'aria-label': 'Staff profile' });
    select.append(element('option', { value: '', text: 'Select staff…' }));
    const staff = await cloud.getStaff();
    for (const person of staff.filter((item) => !roles || roles.includes(item.role))) {
      select.append(element('option', { value: person.id, text: `${person.name} · ${person.role}` }));
    }
    const pin = element('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', minlength: '4', maxlength: '12', placeholder: 'Staff PIN', required: 'required', 'aria-label': 'Staff PIN' });
    const error = element('p', { className: 'form-error', role: 'alert' });
    const submit = element('button', { type: 'submit', className: 'button button--primary', text: 'Continue' });
    form.append(select, pin, error, submit);
    overlay.append(form);
    document.body.append(overlay);
    await new Promise((resolve, reject) => {
      close.addEventListener('click', () => {
        overlay.remove();
        reject(new Error('Staff verification cancelled'));
      });
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close.click();
      });
      form.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') close.click();
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        error.textContent = '';
        submit.disabled = true;
        try {
          const result = await cloud.staffLogin(select.value, pin.value);
          if (roles && !roles.includes(result.staffRole)) {
            sessionStorage.removeItem('nashty_staff_session');
            sessionStorage.removeItem('nashty_staff_role');
            throw new Error('This module requires manager or owner access');
          }
          sessionStorage.setItem('nashty_staff_role', result.staffRole);
          overlay.remove();
          resolve(result.staffRole);
        } catch (cause) {
          error.textContent = cause instanceof Error ? cause.message : 'Unable to verify staff';
        } finally {
          submit.disabled = false;
        }
      });
    });
  }

  async function action(name, payload = {}) {
    const mutation = /\.(save|delete|record|adjust|update|promote)/.test(name);
    try {
      return await global.NashtyCloud.invoke('module-data', { action: name, payload }, mutation ? crypto.randomUUID() : undefined);
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        global.NashtyCloud.clearStaffSession?.();
        await requireStaff({ roles: name.startsWith('cost.') ? ['manager', 'owner'] : undefined });
        return global.NashtyCloud.invoke('module-data', { action: name, payload }, mutation ? crypto.randomUUID() : undefined);
      }
      throw error;
    }
  }

  global.NashtyModuleRuntime = Object.freeze({ element, notify, requireStaff, action });
})(window);
