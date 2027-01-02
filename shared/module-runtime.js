(function moduleRuntime(global) {
  'use strict';

  const pendingStaffRequirements = new Map();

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

  function ensureAuthStyles() {
    if (document.getElementById('nashty-module-auth-styles')) return;
    const style = element('style', { id: 'nashty-module-auth-styles' });
    style.textContent = `
      .auth-overlay{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:20px;background:#090b0e;color:#f3f4f6;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif}
      .auth-card{width:min(420px,100%);display:grid;gap:14px;background:#15191e;border:1px solid #2c343d;border-radius:14px;padding:28px;box-shadow:0 24px 80px rgba(0,0,0,.38)}
      .auth-card h1{margin:0;font-size:24px;line-height:1.15}
      .auth-card .muted{margin:0;color:#9aa3ad;font-size:13px;line-height:1.5}
      .auth-card .eyebrow{margin:0;color:#ff7a2f;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
      .auth-card select,.auth-card input{width:100%;border:1px solid #2c343d;background:#0f1216;color:#f3f4f6;border-radius:9px;padding:11px 12px}
      .auth-card .button,.auth-card .button--primary{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;border:1px solid #f85a00;background:#f85a00;color:#fff;padding:10px 14px;border-radius:9px;cursor:pointer;font-weight:700}
      .auth-card .button:disabled,.auth-card .button--primary:disabled{opacity:.55;cursor:not-allowed}
      .auth-card .form-error{min-height:18px;margin:0;color:#ff8d89;font-size:12px;font-weight:700}
    `;
    document.head.append(style);
  }

  function clearBrowserAuthSession(cloud) {
    cloud?.clearStaffSession?.();
    try {
      cloud?.client?.auth?.signOut?.({ scope: 'local' }).catch(() => {});
    } catch (_) {}
    for (const storage of [sessionStorage, localStorage]) {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (/^sb-.+-auth-token$/.test(key)) storage.removeItem(key);
      }
    }
  }

  function showTerminalLoginRequired(cloud, message = 'Terminal login is required') {
    clearBrowserAuthSession(cloud);
    ensureAuthStyles();
    document.querySelectorAll('.auth-overlay').forEach((node) => node.remove());
    const overlay = element('div', { className: 'auth-overlay' });
    const card = element('div', { className: 'auth-card', role: 'alertdialog', 'aria-modal': 'true' }, [
      element('p', { className: 'eyebrow', text: 'SECURE ACCESS' }),
      element('h1', { text: 'Login terminal diperlukan' }),
      element('p', { className: 'muted', text: 'Masuk dari launcher NASHTY dulu, lalu buka kembali modul CRM atau Cost.' }),
      element('a', { href: '/', className: 'button button--primary', text: 'Buka Launcher' }),
    ]);
    overlay.append(card);
    document.body.append(overlay);
    throw new Error(message);
  }

  async function verifyStaff({ roles } = {}) {
    const cloud = global.NashtyCloud;
    if (!cloud?.enabled) return showTerminalLoginRequired(cloud, 'Supabase configuration is required');
    let auth;
    try {
      ({ data: auth } = await cloud.client.auth.getSession());
    } catch (_) {
      return showTerminalLoginRequired(cloud);
    }
    if (!auth.session) {
      return showTerminalLoginRequired(cloud);
    }
    const rememberedRole = sessionStorage.getItem('nashty_staff_role');
    if (cloud.hasStaffSession() && (!roles || roles.includes(rememberedRole))) return rememberedRole;

    ensureAuthStyles();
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
    let staff;
    try {
      staff = await cloud.getStaff();
    } catch (_) {
      overlay.remove();
      return showTerminalLoginRequired(cloud);
    }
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

  async function requireStaff(options = {}) {
    const roles = Array.isArray(options.roles) ? [...options.roles].sort() : undefined;
    const requirementKey = roles?.join(',') || '*';
    const existing = pendingStaffRequirements.get(requirementKey);
    if (existing) return existing;

    const pending = verifyStaff({ roles });
    pendingStaffRequirements.set(requirementKey, pending);
    try {
      return await pending;
    } finally {
      if (pendingStaffRequirements.get(requirementKey) === pending) {
        pendingStaffRequirements.delete(requirementKey);
      }
    }
  }

  async function action(name, payload = {}) {
    const mutation = /\.(save|delete|record|adjust|update|promote)/.test(name);
    const roles = name.startsWith('cost.') ? ['manager', 'owner'] : undefined;
    await requireStaff({ roles });
    try {
      return await global.NashtyCloud.invoke('module-data', { action: name, payload }, mutation ? crypto.randomUUID() : undefined);
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        global.NashtyCloud.clearStaffSession?.();
        await requireStaff({ roles });
        return global.NashtyCloud.invoke('module-data', { action: name, payload }, mutation ? crypto.randomUUID() : undefined);
      }
      throw error;
    }
  }

  global.NashtyModuleRuntime = Object.freeze({ element, notify, requireStaff, action });
})(window);
