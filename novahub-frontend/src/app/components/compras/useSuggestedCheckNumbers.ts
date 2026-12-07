import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { api } from '../../services/api';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { DINICO_FORMS_FEATURE } from '../ventas/dinico/DinicoFormButton';

type Line = { method: string; bankAccountId?: string; reference?: string };

/** Al elegir cheque y cuenta, propone el número que sigue; se puede cambiar. */
export function useSuggestedCheckNumbers<T extends Line>(lines: T[], setLines: Dispatch<SetStateAction<T[]>>) {
  const enabled = useEnabledTenantFeatures().has(DINICO_FORMS_FEATURE);
  /** Se propone una sola vez por línea y cuenta, para no pisar lo que la persona borre o escriba. */
  const asked = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    lines.forEach((line, index) => {
      if (line.method !== 'CHECK' || !line.bankAccountId || line.reference) return;
      const key = `${index}:${line.bankAccountId}`;
      if (asked.current.has(key)) return;
      asked.current.add(key);
      void api.get<{ next: string | null }>(`/purchases/payments/next-check-number?bankAccountId=${encodeURIComponent(line.bankAccountId)}`)
        .then((result) => {
          if (!result?.next) return;
          setLines((current) => current.map((item, itemIndex) => (itemIndex === index && item.method === 'CHECK' && item.bankAccountId === line.bankAccountId && !item.reference ? { ...item, reference: result.next as string } : item)));
        })
        .catch(() => undefined);
    });
  }, [enabled, lines, setLines]);
}
