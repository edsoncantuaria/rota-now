import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { Button, CopyButton } from '../ui/base';

type Verdict =
  | {
      valid: true;
      company: string;
      issued_at: number;
      issued_by: string | null;
      approved_at: number | null;
      approved_by: string | null;
    }
  | { valid: false; reason: 'not_found' | 'altered' };

/** Enough to tell two records apart, never the whole key. */
export const maskKey = (key: string): string => `ra_••••••${key.slice(-4)}`;

/** The audit record behind a comparison: checked on the server, right here. */
export function AuditRecord({ auditKey }: { auditKey: string }) {
  const { t, locale, errorText } = useI18n();
  const [busy, setBusy] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [problem, setProblem] = useState('');

  const validate = async () => {
    setBusy(true);
    setProblem('');
    try {
      setVerdict(await api<Verdict>(`/api/risk/audit/${auditKey}/verify`));
    } catch (error) {
      setVerdict(null);
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  const person = (at: number, name: string | null) =>
    [formatDateTime(at, locale), name].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-1.5 text-xs" data-testid="audit-record">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-soft">
          {t('risk.audit')} <span className="num whitespace-nowrap">{maskKey(auditKey)}</span>
        </span>
        <Button disabled={busy} onClick={validate}>
          <ShieldCheck size={16} />
          {busy ? t('risk.audit.checking') : t('risk.audit.validate')}
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div role="status">
        {verdict?.valid && (
          <div className="rounded-[3px] border border-route p-2.5">
            <p className="flex items-center gap-1.5 font-semibold text-route">
              <ShieldCheck size={15} aria-hidden="true" />
              {t('risk.audit.valid')}
            </p>
            <p className="mt-1">{verdict.company}</p>
            <p className="text-soft">
              {t('risk.audit.issued', { who: person(verdict.issued_at, verdict.issued_by) })}
            </p>
            {verdict.approved_at !== null && (
              <p className="text-soft">
                {t('risk.audit.approved', {
                  who: person(verdict.approved_at, verdict.approved_by),
                })}
              </p>
            )}
            <div className="mt-2">
              <CopyButton value={auditKey} label={t('risk.audit.copy')} />
            </div>
          </div>
        )}
        {verdict && !verdict.valid && (
          <p className="flex items-start gap-1.5 rounded-[3px] border border-danger p-2.5 text-danger">
            <ShieldAlert size={15} className="shrink-0" aria-hidden="true" />
            {t(verdict.reason === 'altered' ? 'risk.audit.altered' : 'risk.audit.notFound')}
          </p>
        )}
      </div>
    </div>
  );
}
