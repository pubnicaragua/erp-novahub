import { Table } from "@/app/components/ui/table";
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Badge } from '../ui/badge'
import { useCurrency } from '../../contexts/CurrencyContext'
import { useAuth } from '../../contexts/AuthContext'
import { useBranchScope } from '../../hooks/useBranchScope'
import { sourceDocumentsService, supplierLoansService } from '../../services/finanzas.service'
import { toast } from '@/app/services/toast'
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell,
} from 'recharts'
import { FINANCE_AXIS_TICK, FINANCE_GRID, FINANCE_TOOLTIP_WRAPPER, FinanceTooltipCard } from './financeChartTheme'
import { normalizeCurrency, summarizeAmountsByCurrency, type SupportedCurrency } from '../../utils/currency'
import { financeSourceDocumentQueryKeys } from '../../utils/financeSourceDocumentQueryKeys'

const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#8b5cf6', '#3b82f6']

export function FinancePayablesView() {
  const { displayCurrency, displayMode, valuationMode, valuationModeSuffix, formatCurrentAmount, convertAmount, convertCurrentAmount, formatExplicitAmount } = useCurrency()
  const { user, canPerform } = useAuth()
  const { selectedBranchId } = useBranchScope()
  const canReadPurchases = canPerform('PURCHASES', 'view')
    || canPerform('FINANCIAL_PAYABLES', 'view')
    || canPerform('FINANCIAL', 'view')
  const tenantKey = user?.clientTenantId || user?.tenantId || 'current'
  const fmt = (n: number) => formatCurrentAmount(n, displayCurrency)
  const fmtShort = fmt

  const invoicesQuery = useQuery({
    queryKey: financeSourceDocumentQueryKeys.lookup('PURCHASES', tenantKey),
    queryFn: ({ signal }) => sourceDocumentsService.getAllLookup({ origin: 'PURCHASES' }, signal),
    enabled: canReadPurchases,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  })
  const canReadLoanPayables = canPerform('FINANCIAL_SUPPLIER_LOANS', 'view') || canPerform('FINANCIAL_PAYABLES', 'view')
  const loanPayablesQuery = useQuery({
    queryKey: ['finance', 'supplier-loan-payables', tenantKey, selectedBranchId || 'scoped'],
    queryFn: ({ signal }) => supplierLoansService.getPayables({ branchId: selectedBranchId || undefined }, signal),
    enabled: canReadLoanPayables,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: 1,
  })
  const invoices = useMemo(() => {
    const response: any = invoicesQuery.data
    return Array.isArray(response) ? response : (Array.isArray(response?.data) ? response.data : [])
  }, [invoicesQuery.data])
  const loading = invoicesQuery.isLoading || loanPayablesQuery.isLoading
  const loanPayables = Array.isArray(loanPayablesQuery.data) ? loanPayablesQuery.data : []
  const loanBalanceOf = (row: any) => Number(row.outstandingPrincipal || 0) + Number(row.outstandingInterest || 0)
  const loanBalanceInDisplay = (row: any) => toDisplayAmount(loanBalanceOf(row), row.loan?.currency, row.loan?.exchangeRate)

  const pending = invoices.filter((inv: any) => { const s = String(inv.status || '').toUpperCase(); return s !== 'PAID' && s !== 'CANCELLED' && s !== 'CANCELED' })
  const balanceOf = (inv: any) => {
    const amount = Number(inv.balance ?? inv.balanceDue ?? (Number(inv.total || 0) - Number(inv.amountPaid || 0)))
    return valuationMode === 'CURRENT' ? convertCurrentAmount(amount, inv.currency) : convertAmount(amount, inv.currency, inv.exchangeRate)
  }
  const toDisplayAmount = (amount: number, currency?: string, rate?: number) => valuationMode === 'CURRENT'
    ? convertCurrentAmount(amount, currency)
    : convertAmount(amount, currency, rate)
  const payablesRows = [
    ...pending.map((invoice: any) => ({
      id: `invoice-${invoice.id}`,
      supplier: invoice.supplier?.name || invoice.supplierName || invoice.supplier?.businessName || '—',
      reference: invoice.documentType === 'PURCHASE_RECEIPT'
        ? `Recepción ${invoice.number || invoice.code || '—'}`
        : invoice.number || invoice.code || '—',
      dueDate: invoice.dueDate,
      total: toDisplayAmount(Number(invoice.total || 0), invoice.currency, invoice.exchangeRate),
      withholding: toDisplayAmount(Number(invoice.withholdingTotal || 0), invoice.currency, invoice.exchangeRate),
      balance: balanceOf(invoice),
      isReceipt: invoice.documentType === 'PURCHASE_RECEIPT',
      isSupplierLoan: false,
    })),
    ...loanPayables.map((installment: any) => ({
      id: `supplier-loan-${installment.id}`,
      supplier: installment.loan?.supplier?.name || '—',
      reference: `${installment.loan?.number || 'Préstamo'} · Cuota ${installment.sequence ?? '—'}`,
      dueDate: installment.dueDate,
      total: toDisplayAmount(
        Number(installment.principal || 0) + Number(installment.interest || 0),
        installment.loan?.currency,
        installment.loan?.exchangeRate,
      ),
      withholding: 0,
      balance: loanBalanceInDisplay(installment),
      isReceipt: false,
      isSupplierLoan: true,
    })),
  ].sort((left, right) => {
    const leftDue = left.dueDate ? new Date(left.dueDate).getTime() : Number.POSITIVE_INFINITY
    const rightDue = right.dueDate ? new Date(right.dueDate).getTime() : Number.POSITIVE_INFINITY
    return leftDue - rightDue
  })
  const overdue = pending.filter((inv: any) => { const due = inv.dueDate ? new Date(inv.dueDate) : null; return due && due < new Date() })
  const overdueLoanPayables = loanPayables.filter((row: any) => { const due = row.dueDate ? new Date(row.dueDate) : null; return due && due < new Date() })
  const totalPending = pending.reduce((a: number, inv: any) => a + balanceOf(inv), 0) + loanPayables.reduce((a: number, row: any) => a + loanBalanceInDisplay(row), 0)
  const totalOverdue = overdue.reduce((a: number, inv: any) => a + balanceOf(inv), 0) + overdueLoanPayables.reduce((a: number, row: any) => a + loanBalanceInDisplay(row), 0)
  const notDue = totalPending - totalOverdue
  const originalCurrencies = [...new Set([
    ...summarizeAmountsByCurrency(pending, () => 0, (inv: any) => inv.currency).map((item) => item.currency),
    ...loanPayables.map((row: any) => normalizeCurrency(row.loan?.currency)),
  ])] as SupportedCurrency[]
  const originalSum = (rows: any[], currency: SupportedCurrency) => rows
    .filter((inv) => normalizeCurrency(inv.currency) === currency)
    .reduce((sum, inv) => sum + Number(inv.balance ?? inv.balanceDue ?? (Number(inv.total || 0) - Number(inv.amountPaid || 0))), 0)
  const originalPending = (currency: SupportedCurrency) => originalSum(pending, currency) + loanPayables
    .filter((row: any) => normalizeCurrency(row.loan?.currency) === currency)
    .reduce((sum: number, row: any) => sum + loanBalanceOf(row), 0)
  const originalOverdue = (currency: SupportedCurrency) => originalSum(overdue, currency) + overdueLoanPayables
    .filter((row: any) => normalizeCurrency(row.loan?.currency) === currency)
    .reduce((sum: number, row: any) => sum + loanBalanceOf(row), 0)
  const renderMoneyKpi = (label: string, total: number, color: string, amountByCurrency: (currency: SupportedCurrency) => number) => displayMode === 'ORIGINAL'
    ? originalCurrencies.map((currency) => <Card key={`${label}-${currency}`} className="min-w-0 rounded-2xl border-border/40 bg-card shadow-sm"><CardContent className="p-4"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label} ({currency})</p><p className={`text-2xl font-black tabular-nums ${color}`}>{formatExplicitAmount(amountByCurrency(currency), currency)}</p></CardContent></Card>)
    : <Card className="min-w-0 rounded-2xl border-border/40 bg-card shadow-sm"><CardContent className="p-4"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}{valuationModeSuffix}</p><p className={`text-2xl font-black tabular-nums ${color}`}>{fmt(total)}</p></CardContent></Card>

  const agingData = ['0-30', '31-60', '61-90', '+90'].map(label => {
    const [min, max] = label === '+90' ? [91, Infinity] : label.split('-').map(Number)
    const total = overdue.filter((inv: any) => { const due = inv.dueDate ? new Date(inv.dueDate) : null; if (!due) return false; const days = Math.floor((new Date().getTime() - due.getTime()) / (1000 * 60 * 60 * 24)); return days >= min && days <= max }).reduce((a: number, inv: any) => a + balanceOf(inv), 0)
      + overdueLoanPayables.filter((row: any) => { const due = row.dueDate ? new Date(row.dueDate) : null; if (!due) return false; const days = Math.floor((new Date().getTime() - due.getTime()) / (1000 * 60 * 60 * 24)); return days >= min && days <= max }).reduce((sum: number, row: any) => sum + loanBalanceInDisplay(row), 0)
    return { label, amount: total }
  })

  const creditorTotals = new Map<string, { name: string; amount: number }>()
  pending.forEach((inv: any) => {
    const name = inv.supplier?.name || inv.supplierName || inv.supplier?.businessName || 'Proveedor'
    const id = String(inv.supplier?.id || name)
    const current = creditorTotals.get(id) || { name, amount: 0 }
    current.amount += balanceOf(inv)
    creditorTotals.set(id, current)
  })
  loanPayables.forEach((row: any) => {
    const name = row.loan?.supplier?.name || 'Proveedor'
    const id = String(row.loan?.supplier?.id || name)
    const current = creditorTotals.get(id) || { name, amount: 0 }
    current.amount += loanBalanceInDisplay(row)
    creditorTotals.set(id, current)
  })
  const topCreditors = [...creditorTotals.values()].sort((a, b) => b.amount - a.amount).slice(0, 5)

  return (
    <div className="min-w-0 space-y-6">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <AlertTriangle className="size-5 text-primary" />
        <h3 className="text-lg font-black uppercase tracking-tight text-foreground">Cuentas por Pagar{valuationModeSuffix}</h3>
        <Badge variant="outline" className="text-xs">{pending.length + loanPayables.length} obligaciones pendientes</Badge>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {renderMoneyKpi('Total por Pagar', totalPending, 'text-amber-500', originalPending)}
        {renderMoneyKpi('Vencido', totalOverdue, 'text-rose-500', originalOverdue)}
        {renderMoneyKpi('Por Vencer', notDue, 'text-emerald-500', (currency) => originalPending(currency) - originalOverdue(currency))}
        <Card className="min-w-0 rounded-2xl border-border/40 bg-card shadow-sm">
          <CardContent className="p-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Obligaciones pendientes</p>
            <p className="text-2xl font-black tabular-nums text-foreground">{pending.length + loanPayables.length}</p>
            <p className="text-[9px] text-muted-foreground">documentos y cuotas de préstamos</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="min-w-0 rounded-2xl border-border/40 bg-card shadow-sm">
          <CardHeader className="pb-0 px-5 pt-4">
            <CardTitle className="text-sm font-black uppercase tracking-tight text-foreground">Antigüedad de Saldos</CardTitle>
            <p className="text-[10px] text-muted-foreground">Distribución de facturas vencidas por rango de días</p>
          </CardHeader>
          <CardContent className="min-w-0 overflow-visible px-2 pb-3">
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={agingData} margin={{ top: 12, right: 20, left: 8, bottom: 14 }}>
                <defs><linearGradient id="ageG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ef4444" stopOpacity={0.85} /><stop offset="100%" stopColor="#ef4444" stopOpacity={0.55} /></linearGradient></defs>
                <CartesianGrid strokeDasharray="4 4" stroke={FINANCE_GRID} opacity={0.45} vertical={false} />
                <XAxis dataKey="label" tick={FINANCE_AXIS_TICK} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tick={FINANCE_AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={(v: number) => fmtShort(v)} width={64} />
                <Tooltip content={<FinanceTooltipCard formatter={fmt} />} wrapperStyle={FINANCE_TOOLTIP_WRAPPER} cursor={{ stroke: '#3b82f6', strokeWidth: 1, strokeDasharray: '4 4' }} />
                <Bar dataKey="amount" name="Saldo vencido" fill="url(#ageG)" radius={[6, 6, 0, 0]} maxBarSize={52} onClick={(data: any) => toast.info(`CxP vencido ${data.label}: ${fmt(data.amount)}`)} style={{ cursor: 'pointer' }} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card className="min-w-0 rounded-2xl border-border/40 bg-card shadow-sm">
          <CardHeader className="pb-0 px-5 pt-4">
            <CardTitle className="text-sm font-black uppercase tracking-tight text-foreground">Deuda por Proveedor</CardTitle>
            <p className="text-[10px] text-muted-foreground">Top 5 proveedores con mayor saldo pendiente</p>
          </CardHeader>
          <CardContent className="min-w-0 overflow-visible px-2 pb-3">
            {topCreditors.length === 0 ? (
              <p className="text-xs text-muted-foreground py-12 text-center">Sin proveedores con deuda</p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={topCreditors} layout="vertical" margin={{ top: 8, right: 20, left: 8, bottom: 14 }}>
                  <CartesianGrid strokeDasharray="4 4" stroke={FINANCE_GRID} opacity={0.45} horizontal={false} />
                  <XAxis type="number" tick={FINANCE_AXIS_TICK} tickFormatter={(v: number) => fmtShort(v)} tickMargin={8} />
                  <YAxis dataKey="name" type="category" tick={{ ...FINANCE_AXIS_TICK, fill: 'var(--foreground)', fontWeight: 500 }} width={96} />
                  <Tooltip content={<FinanceTooltipCard formatter={fmt} />} wrapperStyle={FINANCE_TOOLTIP_WRAPPER} cursor={{ stroke: '#3b82f6', strokeWidth: 1, strokeDasharray: '4 4' }} />
                  <Bar dataKey="amount" name="Saldo pendiente" radius={[0, 5, 5, 0]} maxBarSize={32} onClick={(data: any) => toast.info(`${data.name}: ${fmt(data.amount)}`)} style={{ cursor: 'pointer' }}>
                    {topCreditors.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl border-border/40 bg-card shadow-sm">
        <CardHeader className="pb-2 px-5 pt-4">
          <CardTitle className="text-sm font-black uppercase tracking-tight text-foreground">Documentos pendientes con proveedores</CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-4">
          {(invoicesQuery.isError || loanPayablesQuery.isError) && <p role="alert" className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">No se pudieron cargar todos los saldos pendientes. Reintenta la consulta para ver los datos faltantes.</p>}
          {loading ? (
            <div className="text-center py-8 text-sm text-muted-foreground">Cargando...</div>
          ) : payablesRows.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground"><CheckCircle2 className="size-8 mx-auto mb-2 text-emerald-500/50" /><p>{invoicesQuery.isError || loanPayablesQuery.isError ? 'No se pudo confirmar si hay obligaciones pendientes.' : 'No hay obligaciones pendientes de pago.'}</p></div>
          ) : (
            <div className="space-y-3">
            <div className="hidden overflow-x-auto md:block">
              <Table bare responsiveCards={false} copyableCells={false} className="w-full text-xs">
                <thead><tr className="border-b border-border text-muted-foreground">
                  <th className="text-left py-2 font-bold uppercase tracking-wider">Proveedor</th>
                  <th className="text-left py-2 font-bold uppercase tracking-wider">Documento</th>
                  <th className="text-left py-2 font-bold uppercase tracking-wider">Vencimiento</th>
                  <th className="text-right py-2 font-bold uppercase tracking-wider">Total</th>
                  <th className="text-right py-2 font-bold uppercase tracking-wider">Retenciones</th>
                  <th className="text-right py-2 font-bold uppercase tracking-wider">Saldo</th>
                  <th className="text-center py-2 font-bold uppercase tracking-wider">Estado</th>
                </tr></thead>
                <tbody>
                  {payablesRows.map((row) => {
                    const due = row.dueDate ? new Date(row.dueDate) : null
                    const daysOverdue = due ? Math.floor((new Date().getTime() - due.getTime()) / (1000 * 60 * 60 * 24)) : 0
                    return (
                      <tr key={row.id} className="border-b border-border/20">
                        <td className="py-2 font-medium text-foreground">{row.supplier}</td>
                        <td className="py-2 font-mono text-primary">
                          {row.reference}
                          {row.isReceipt && <Badge variant="outline" className="ml-2 border-amber-500/30 text-[9px] text-amber-600">Factura pendiente</Badge>}
                          {row.isSupplierLoan && <Badge variant="outline" className="ml-2 border-primary/30 text-[9px] text-primary">Préstamo recibido</Badge>}
                        </td>
                        <td className="py-2 text-muted-foreground">{due ? due.toLocaleDateString('es-NI') : '—'}</td>
                        <td className="py-2 text-right font-mono text-foreground">{fmt(row.total)}</td>
                        <td className="py-2 text-right font-mono text-amber-500">{fmt(row.withholding)}</td>
                        <td className="py-2 text-right font-black text-foreground">{fmt(row.balance)}</td>
                        <td className="py-2 text-center">
                          {daysOverdue > 0 ? <Badge variant="destructive" className="text-[9px]">{daysOverdue}d vencido</Badge> : <Badge variant="secondary" className="text-[9px]">Al día</Badge>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </Table>
            </div>
            <div className="space-y-2 md:hidden">
              {payablesRows.map((row) => {
                const due = row.dueDate ? new Date(row.dueDate) : null
                const daysOverdue = due ? Math.floor((new Date().getTime() - due.getTime()) / (1000 * 60 * 60 * 24)) : 0
                return (
                  <div key={row.id} className="min-w-0 rounded-xl border border-border/40 bg-muted/20 p-3">
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-xs font-bold text-foreground">{row.supplier}</p>
                        <p className="mt-1 break-words text-[10px] font-mono text-primary">{row.reference}</p>
                        {row.isReceipt && <Badge variant="outline" className="mt-1 border-amber-500/30 text-[9px] text-amber-600">Factura pendiente</Badge>}
                        {row.isSupplierLoan && <Badge variant="outline" className="mt-1 border-primary/30 text-[9px] text-primary">Préstamo recibido</Badge>}
                      </div>
                      {daysOverdue > 0 ? <Badge variant="destructive" className="shrink-0 text-[9px]">{daysOverdue}d vencido</Badge> : <Badge variant="secondary" className="shrink-0 text-[9px]">Al día</Badge>}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/30 pt-3 text-[10px]">
                      <div><span className="block text-muted-foreground">Vencimiento</span><span>{due ? due.toLocaleDateString('es-NI') : '—'}</span></div>
                      <div><span className="block text-muted-foreground">Total</span><span className="font-mono">{fmt(row.total)}</span></div>
                      <div><span className="block text-muted-foreground">Retenciones</span><span className="font-mono text-amber-500">{fmt(row.withholding)}</span></div>
                      <div><span className="block text-muted-foreground">Saldo</span><span className="font-black">{fmt(row.balance)}</span></div>
                    </div>
                  </div>
                )
              })}
            </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
