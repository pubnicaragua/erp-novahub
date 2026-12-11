import { useAuth } from '../contexts/AuthContext';
import { isEnterpriseModuleInFamily } from '../constants/enterpriseModules';
import { hrService } from '../services/hr.service';
import { useTenantQuery } from './useTenantQuery';

const HR_PAYMENT_REQUEST_MODULES = ['HR_PAYROLL', 'HR_TRAINING', 'HR_BENEFITS'] as const;

export function useHrPaymentRequestIntegrationPolicy() {
  const { user, canPerform } = useAuth();
  const tenantKey = user?.clientTenantId || user?.tenantId;
  const enabledModules = user?.managerMode && Array.isArray(user.managerEnabledModules)
    ? user.managerEnabledModules
    : user?.enabledModules ?? [];
  const hasHrSubscription = user?.isPlatformAdmin
    || enabledModules.some((module) => isEnterpriseModuleInFamily(module, 'HR'));
  const canReadPaymentRequests = HR_PAYMENT_REQUEST_MODULES.some((module) => canPerform(module, 'view'));

  return useTenantQuery(
    ['hr', 'payment-request-integration-policy'],
    () => hrService.getPaymentRequestIntegrationPolicy(),
    {
      enabled: Boolean(tenantKey) && hasHrSubscription && canReadPaymentRequests,
      staleTime: 0,
      refetchOnMount: 'always',
      retry: 0,
    },
  );
}
