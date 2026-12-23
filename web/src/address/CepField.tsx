import { LoaderCircle, RotateCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { cepDigits, maskCep } from '../../../src/domain/address-fields';
import { useI18n } from '../i18n';
import { lookupCep, type CepAddress } from '../lib/geocode';
import { Button, Field, Input } from '../ui/base';

type State = 'idle' | 'loading' | 'not_found' | 'failed';

/** Eight digits look the street up by themselves; every other field stays free either way. */
export function CepField({
  value,
  onDigits,
  onFound,
}: {
  value: string;
  onDigits: (digits: string) => void;
  /** `keepFocus` is false when the user already left the field. */
  onFound: (address: CepAddress, keepFocus: boolean) => void;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<State>('idle');
  const input = useRef<HTMLInputElement>(null);
  // Only the latest lookup may answer.
  const request = useRef(0);

  const lookup = async (digits: string) => {
    const id = ++request.current;
    setState('loading');
    try {
      const address = await lookupCep(digits);
      if (id !== request.current) return;
      setState('idle');
      onFound(address, document.activeElement === input.current);
    } catch (error) {
      if (id !== request.current) return;
      const code = (error as { code?: string }).code;
      setState(code === 'cep_not_found' || code === 'invalid_data' ? 'not_found' : 'failed');
    }
  };

  return (
    <div>
      <Field label={t('address.cep')}>
        {(field) => (
          <Input
            {...field}
            ref={input}
            className="num max-w-40"
            inputMode="numeric"
            autoComplete="off"
            placeholder="00000-000"
            value={maskCep(value)}
            onChange={(e) => {
              const digits = cepDigits(e.target.value);
              if (digits === value) return;
              request.current += 1;
              setState('idle');
              onDigits(digits);
              if (digits.length === 8) void lookup(digits);
            }}
            onBlur={() => {
              if (value && value.length < 8) setState('not_found');
            }}
          />
        )}
      </Field>
      <div aria-live="polite" data-testid="cep-status">
        {state === 'loading' && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-soft">
            <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
            {t('address.cepSearching')}
          </p>
        )}
        {state === 'not_found' && (
          <p className="anim-pop mt-1 text-xs text-warn-ink">{t('address.cepNotFound')}</p>
        )}
        {state === 'failed' && (
          <div className="anim-pop mt-1 flex flex-wrap items-center gap-2">
            <p className="text-xs text-danger">{t('address.cepFailed')}</p>
            <Button className="!min-h-8" onClick={() => void lookup(value)}>
              <RotateCw size={14} aria-hidden="true" />
              {t('common.retry')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
