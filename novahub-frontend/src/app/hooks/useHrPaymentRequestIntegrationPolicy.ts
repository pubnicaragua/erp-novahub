import { useAuth } from '../contexts/AuthContext';
import { hrService } from '../services/hr.service';
import { useTenantQuery } from './useTenantQuery';

const HR_PAYMENT_REQUEST_MODULES = ['HR_PAYROLL', 'HR_TRAINING', 'HR_BENEFITS'] as const;

export function useHrPaymentRequestIntegrationPolicy() {
  const { user, canPerform } = useAuth();
  const tenantKey = user?.clientTenantId || user?.tenantId;
  const canReadPaymentRequests = HR_PAYMENT_REQUEST_MODULES.some((module) => canPerform(module, 'view'));

  return useTenantQuery(
    ['hr', 'payment-request-integration-policy'],
    () => hrService.getPaymentRequestIntegrationPolicy(),
    {
      enabled: Boolean(tenantKey) && canReadPaymentRequests,
      staleTime: 0,
      refetchOnMount: 'always',
      retry: 0,
    },
  );
}
