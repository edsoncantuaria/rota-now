/* Account entries of the board menu: subscription, data export and account removal (password again). */
import { post } from '../api.js';
import { apiMessage } from '../forms.js';
import { t } from '../i18n.js';
import { esc, modal, toast } from '../ui.js';
import { S } from './state.js';
import { openSubscription } from './payments.js';

function removeAccount() {
  modal({
    title: t('account.deleteTitle'),
    alert: true,
    body: `<p>${t('account.deleteText')}</p><div class="campo"><label for="del-password">${esc(t('auth.password'))}</label><input id="del-password" type="password" autocomplete="current-password"><span class="erro" id="del-error" role="alert"></span></div>`,
    actions: [
      { label: t('account.deleteKeep') },
      {
        label: t('account.deleteConfirm'),
        primary: true,
        run: async (box) => {
          const input = box.querySelector('#del-password');
          const error = box.querySelector('#del-error');
          if (!input.value) {
            error.textContent = t('account.passwordNeeded');
            input.focus();
            return false;
          }
          try {
            await post('/api/account/delete', { password: input.value });
          } catch (failure) {
            error.textContent =
              failure.code === 'invalid_credentials'
                ? t('account.wrongPassword')
                : apiMessage(failure);
            input.focus();
            return false;
          }
          location.href = '/';
        },
      },
    ],
  });
}

export const accountItems = () => [
  ...(S.payments?.subscriptionEnabled
    ? [{ label: t('sub.menu'), icon: 'relogio', action: () => void openSubscription() }]
    : []),
  {
    label: t('account.export'),
    icon: 'baixar',
    action: () => {
      location.href = '/api/account/export';
      toast(t('account.exported'));
    },
  },
  {
    label: t('auth.logout'),
    icon: 'sair',
    action: async () => {
      await post('/api/auth/logout');
      location.href = '/';
    },
  },
  { label: t('account.delete'), icon: 'fechar', danger: true, action: removeAccount },
];
