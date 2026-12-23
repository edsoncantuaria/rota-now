import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { Role } from '../lib/types';
import { Button, Field, IconButton, Input, PasswordInput, Select } from '../ui/base';
import { Drawer, Section, useFeedback, LoadFailed } from '../ui/overlay';

interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** The signed-in account: it cannot remove itself. */
  self?: boolean;
}
const ROLES: Role[] = ['admin', 'dispatcher', 'viewer'];

export function TeamPanel({ admin, onClose }: { admin: boolean; onClose: () => void }) {
  const { t, errorText } = useI18n();
  const { toast, confirm } = useFeedback();
  const [members, setMembers] = useState<Member[]>([]);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'dispatcher' as Role,
  });
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState('');
  const options = ROLES.map((id) => ({ id, label: t(`team.${id}`) }));

  useEffect(() => {
    api<{ members: Member[] }>('/api/team').then(
      (res) => {
        setMembers(res.members);
        setFailure('');
      },
      (e) => setFailure(errorText(e)),
    );
  }, [version]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      toast(errorText(error), 'bad');
    }
    setVersion((v) => v + 1);
  };

  return (
    <Drawer title={t('team.title')} onClose={onClose}>
      {failure && <LoadFailed message={failure} onRetry={() => setVersion((v) => v + 1)} />}
      <ul className="stagger divide-y divide-line border-b border-line">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-2 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{m.name}</p>
              <p className="truncate text-xs text-soft">{m.email}</p>
            </div>
            {admin ? (
              <>
                <div className="w-36">
                  <Select
                    label={`${t('team.role')}: ${m.name}`}
                    value={m.role}
                    options={options}
                    onChange={(role) =>
                      run(() => api(`/api/team/${m.id}`, { method: 'PATCH', body: { role } }))
                    }
                  />
                </div>
                {m.self ? (
                  <span className="size-10" aria-hidden="true" />
                ) : (
                  <IconButton
                    label={t('team.removeTitle', { name: m.name })}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: t('team.removeTitle', { name: m.name }),
                          text: t('team.removeText'),
                          confirm: t('common.remove'),
                        })
                      )
                        await run(() => api(`/api/team/${m.id}`, { method: 'DELETE' }));
                    }}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                )}
              </>
            ) : (
              <span className="eyebrow">{t(`team.${m.role}`)}</span>
            )}
          </li>
        ))}
      </ul>
      {admin && (
        <Section title={t('team.new')}>
          <form
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (form.name.trim().length < 2 || !form.email.includes('@'))
                return toast(t('error.invalid_data'), 'bad');
              if (form.password.length < 8) return toast(t('auth.field.password_short'), 'bad');
              void run(async () => {
                await api('/api/team', { body: form });
                setForm({ name: '', email: '', password: '', role: 'dispatcher' });
              });
            }}
          >
            <Field label={t('common.name')}>
              {(f) => (
                <Input
                  {...f}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('common.email')}>
              {(f) => (
                <Input
                  {...f}
                  type="email"
                  autoComplete="off"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('common.password')} hint={t('auth.passwordHint')}>
              {(f) => (
                <PasswordInput
                  {...f}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              )}
            </Field>
            <Select
              label={t('team.role')}
              value={form.role}
              options={options}
              onChange={(role) => setForm({ ...form, role: role as Role })}
            />
            <Button type="submit">{t('common.add')}</Button>
          </form>
        </Section>
      )}
    </Drawer>
  );
}
