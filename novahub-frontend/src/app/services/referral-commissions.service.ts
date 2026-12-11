import { api } from './api';

export interface ReferralRule { id: string; referrerName: string; customerId: string; customerName: string; productKey: string; ratePerUnit: number; retentionRate: number; isActive: boolean }
export interface ReferralRow { date: string; invoiceNumber: string; customerId: string; customerName: string; referrer: string; product: string; quantity: number; unit?: string; rate: number; commission: number; retentionRate: number; retention: number; net: number; ruleId: string }
export interface ReferralSummary { referrer: string; quantity: number; commission: number; retention: number; net: number }
export interface ReferralReport { from?: string; to?: string; rows: ReferralRow[]; summary: ReferralSummary[]; totals: { quantity: number; commission: number; retention: number; net: number }; rulesCount: number }
export type ReferralRuleInput = Pick<ReferralRule, 'referrerName' | 'customerId' | 'productKey' | 'ratePerUnit' | 'retentionRate'>;

export const referralCommissionsService = {
  report: (params: { from?: string; to?: string }, signal?: AbortSignal) => api.get<ReferralReport>('/referral-commissions/report', { params, signal }),
  rules: (signal?: AbortSignal) => api.get<ReferralRule[]>('/referral-commissions/rules', { signal }),
  createRule: (data: ReferralRuleInput) => api.post<ReferralRule>('/referral-commissions/rules', data),
  updateRule: (id: string, data: Partial<ReferralRuleInput> & { isActive?: boolean }) => api.put<ReferralRule>(`/referral-commissions/rules/${id}`, data),
};
