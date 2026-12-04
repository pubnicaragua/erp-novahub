import React, { useState, useEffect } from 'react';
import { fetchAllReportPages } from '../../utils/reportPagination';
import { 
  FileText, CreditCard, Receipt, ShoppingCart, 
  History, TrendingUp, AlertCircle, Calendar,
  RefreshCw, CornerUpLeft, StickyNote, Mail, Phone, MapPin
} from 'lucide-react';
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription 
} from '../ui/dialog';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { PdfDownloadButton } from '../ui/PdfDownloadButton';
import { Badge } from '../ui/badge';
import { ScrollArea } from '../ui/scroll-area';
import { 
  invoicesService, paymentsService, estimatesService, 
  salesOrdersService, recurringInvoicesService, 
  salesReturnsService, creditNotesService 
} from '../../services/ventas.service';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { toast } from '@/app/services/toast';
import { cn } from '../ui/utils';
import type { Customer } from '../../types';
import type { PdfDownloadFormat } from '../../utils/pdfDownloadFormats';
import { exportCustomerTransactionsPdf } from '../../utils/customerTransactionsExport';
import { pdfStatusLabel } from '../../utils/pdfStatus';
import { formatCivilDateTime } from '../../utils/dateFormat';
import { getCustomerDisplayName, getCustomerDisplaySubtitle } from '../../utils/customer-display';

interface CustomerDetailsModalProps {
  customer: Customer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CustomerDetailsModal({ customer, open, onOpenChange }: CustomerDetailsModalProps) {
  const { formatConvertedAmount } = useCurrency();
  const { user } = useAuth();
  const { themeConfig } = useTheme();
  const [loading, setLoading] = useState(false);
  const [transactions, setTransactions] = useState<any[]>([]);

  useEffect(() => {
    if (open && customer) {
      fetchHistory();
    }
  }, [open, customer]);

  const fetchHistory = async () => {
    if (!customer) return;
    setLoading(true);
    try {
      // Helper following VentasPage.tsx pattern to handle different API response formats
      const toArr = (res: any) => Array.isArray(res) ? res : (res?.data || []);
      
      // El backend ignora pageSize fuera de 50/100/200 (devolvía solo 50 de todo el tenant) y el
      // historial se filtraba luego en el navegador. Ahora se filtra por cliente en el servidor y
      // se recorren todas las páginas.
      const allForCustomer = (fetchPage: (f: any) => Promise<any>) =>
        fetchAllReportPages((page) => fetchPage({ ...page, customerId: customer.id }), { pageSize: 200 });

      const [
        invoicesRes, recurringRes, paymentsRes, 
        returnsRes, creditNotesRes, estimatesRes, ordersRes
      ] = await Promise.all([
        allForCustomer((f) => invoicesService.getAll(f)),
        allForCustomer((f) => recurringInvoicesService.getAll(f)),
        allForCustomer((f) => paymentsService.getAll(f)),
        allForCustomer((f) => salesReturnsService.getAll(f)),
        allForCustomer((f) => creditNotesService.getAll(f)),
        allForCustomer((f) => estimatesService.getAll(f)),
        allForCustomer((f) => salesOrdersService.getAll(f))
      ]);

      const matchCustomer = (item: any) => 
        item.customerId === customer.id || 
        item.customer?.id === customer.id ||
        (item.customer?.code && item.customer.code === customer.code);

      const invoices = toArr(invoicesRes).filter(matchCustomer);
      const recurring = toArr(recurringRes).filter(matchCustomer);
      const payments = toArr(paymentsRes).filter(matchCustomer);
      const returns = toArr(returnsRes).filter(matchCustomer);
      const creditNotes = toArr(creditNotesRes).filter(matchCustomer);
      const estimates = toArr(estimatesRes).filter(matchCustomer);
      const orders = toArr(ordersRes).filter(matchCustomer);

      // Map with distinct colors and icons
      const all: any[] = [
        ...invoices.map(x => ({ ...x, type: 'INVOICE', label: 'Factura', color: 'text-blue-500', bg: 'bg-blue-500/10', icon: FileText })),
        ...recurring.map(x => ({ ...x, type: 'RECURRING', label: 'F. Recurrente', color: 'text-indigo-500', bg: 'bg-indigo-500/10', icon: RefreshCw })),
        ...payments.map(x => ({ ...x, type: 'PAYMENT', label: 'Pago', color: 'text-emerald-500', bg: 'bg-emerald-500/10', icon: CreditCard, total: x.amount })),
        ...returns.map(x => ({ ...x, type: 'RETURN', label: 'Devolución', color: 'text-rose-500', bg: 'bg-rose-500/10', icon: CornerUpLeft })),
        ...creditNotes.map(x => ({ 
          ...x, 
          type: 'CREDIT_NOTE', 
          label: 'Nota Crédito', 
          color: 'text-orange-500', 
          bg: 'bg-orange-500/10', 
          icon: StickyNote
        })),
        ...estimates.map(x => ({ ...x, type: 'ESTIMATE', label: 'Cotización', color: 'text-amber-500', bg: 'bg-amber-500/10', icon: Receipt })),
        ...orders.map(x => ({ ...x, type: 'ORDER', label: 'Orden', color: 'text-violet-500', bg: 'bg-violet-500/10', icon: ShoppingCart }))
      ];

      all.sort((a, b) => {
        const timeA = new Date(a.createdAt || a.date).getTime();
        const timeB = new Date(b.createdAt || b.date).getTime();
        return timeB - timeA;
      });
      setTransactions(all);
    } catch (error) {
      console.error('Error fetching customer history:', error);
      toast.apiFailure(error, 'No se pudo cargar el historial de transacciones del cliente.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportPDF = async (format: PdfDownloadFormat) => {
    if (!customer) return;
    try {
      await exportCustomerTransactionsPdf({
        rows: transactions.map((transaction: any) => ({
          id: transaction.id,
          kind: transaction.label || transaction.type,
          number: transaction.number || transaction.code || transaction.id || '—',
          date: transaction.date || transaction.createdAt || transaction.startDate,
          status: transaction.status,
          amount: Number(transaction.total ?? transaction.amount ?? 0),
          currency: transaction.currency || 'NIO',
          description: transaction.description || transaction.name || transaction.category || transaction.label || '—',
          branchName: transaction.branchName,
        })),
        customerName: customer.name,
        customerData: customer,
        tenantName: user?.tenantName || 'Empresa',
        tenantLogo: themeConfig?.logo,
        pdfFormat: format,
      });
      toast.success('Estado de cuenta exportado');
    } catch (error) {
      toast.apiFailure(error, 'No se pudo generar el PDF del estado de cuenta del cliente.');
    }
  };

  if (!customer) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl p-0 flex flex-col h-[90vh] max-h-[900px] overflow-hidden bg-background border-border shadow-2xl">
        {/* Header Section */}
        <DialogHeader className="p-6 md:p-8 bg-card border-b shrink-0">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-5 text-left">
              <div className="size-16 rounded-3xl bg-primary/10 flex items-center justify-center font-black text-primary text-2xl border border-primary/20 shadow-sm">
                {getCustomerDisplayName(customer).charAt(0).toUpperCase()}
              </div>
              <div>
                <DialogTitle className="text-2xl font-black uppercase tracking-tight text-foreground">{getCustomerDisplayName(customer)}</DialogTitle>
                {getCustomerDisplaySubtitle(customer) && <p className="mt-1 text-sm font-medium text-muted-foreground">{getCustomerDisplaySubtitle(customer)}</p>}
                <div className="flex flex-wrap items-center gap-3 mt-1.5">
                  <Badge variant="outline" className="text-[10px] font-black uppercase tracking-widest bg-primary/5 text-primary border-primary/20">
                    {customer.code}
                  </Badge>
                  <span className="text-[11px] font-bold text-muted-foreground flex items-center gap-1.5">
                    <Mail className="size-3" /> {customer.email || 'N/A'}
                  </span>
                </div>
              </div>
            </div>
            <PdfDownloadButton onDownload={(format) => void handleExportPDF(format)} includePageSizes label="Exportar PDF" className="h-12 rounded-2xl px-6 text-[11px] font-black uppercase tracking-widest shadow-xl shadow-primary/20" disabled={loading} />
          </div>
        </DialogHeader>

        {/* Content Area */}
        <ScrollArea className="flex-1 min-h-0 overflow-auto bg-slate-50/30 dark:bg-transparent">
          <div className="p-6 md:p-8 space-y-8">
            
            {/* KPI Cards: Responsive Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Card className="rounded-3xl border-border/50 shadow-sm bg-card overflow-hidden group hover:border-rose-500/30 transition-colors">
                <CardContent className="p-6">
                  <div className="flex items-center gap-4">
                    <div className="size-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center shadow-inner">
                      <TrendingUp className="size-6" />
                    </div>
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 mb-1">Saldo Deudor</p>
                      <p className="text-2xl font-black text-rose-500 tabular-nums tracking-tighter leading-none">
                        {formatConvertedAmount(customer.balance || 0, 'NIO')}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-3xl border-border/50 shadow-sm bg-card overflow-hidden group hover:border-primary/30 transition-colors">
                <CardContent className="p-6">
                  <div className="flex items-center gap-4">
                    <div className="size-12 rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shadow-inner">
                      <AlertCircle className="size-6" />
                    </div>
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[0.2em] text-muted-foreground/60 mb-1">Límite de Crédito</p>
                      <p className="text-2xl font-black text-foreground tabular-nums tracking-tighter leading-none">
                        {formatConvertedAmount(customer.creditLimit || 0, 'NIO')}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* General Info Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 bg-card p-8 rounded-3xl shadow-sm border border-border/50 relative overflow-hidden">
              <div className="space-y-5">
                <div className="relative z-10">
                  <p className="font-black uppercase tracking-widest text-[10px] text-muted-foreground/50 mb-1.5 flex items-center gap-2">
                    <UserPlus className="size-3" /> Contacto Principal
                  </p>
                  <p className="font-bold text-sm text-foreground">{customer.contactName || 'No asignado'}</p>
                </div>
              </div>
              <div className="space-y-5">
                <div className="relative z-10">
                  <p className="font-black uppercase tracking-widest text-[10px] text-muted-foreground/50 mb-1.5 flex items-center gap-2">
                    <Phone className="size-3" /> Teléfono Directo
                  </p>
                  <p className="font-bold text-sm text-foreground tabular-nums">{customer.phone || 'No registrado'}</p>
                </div>
              </div>
              {/* Subtle background decoration */}
              <div className="absolute -bottom-10 -right-10 size-40 bg-primary/5 rounded-full blur-3xl pointer-events-none" />
            </div>

            {/* Transaction History Timeline */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-border/50 pb-4">
                <h4 className="text-[13px] font-black uppercase tracking-[0.2em] text-foreground flex items-center gap-3">
                  <History className="size-4 text-primary" /> Historial de Movimientos
                </h4>
                {loading && (
                  <div className="flex items-center gap-2 uppercase font-black text-[9px] text-primary tracking-widest">
                    Sincronizando... <div className="size-3 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
                  </div>
                )}
              </div>

              <div className="space-y-3">
                {transactions.map((it, idx) => (
                  <div 
                    key={idx} 
                    className="group relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-card hover:bg-slate-50 dark:hover:bg-slate-900/40 border border-border/50 rounded-3xl transition-all duration-300 hover:shadow-md hover:-translate-y-0.5"
                  >
                    <div className="flex items-center gap-4 sm:gap-5 text-left">
                      <div className={cn(
                        "size-10 sm:size-12 rounded-2xl flex items-center justify-center transition-all duration-300 group-hover:scale-110 shadow-sm shrink-0", 
                        it.bg, it.color
                      )}>
                        <it.icon className="size-5 sm:size-6" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-[15px] font-black text-foreground tracking-tight truncate max-w-[120px] xs:max-w-none">{it.number}</span>
                          <span className={cn(
                            "text-[9px] sm:text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full whitespace-nowrap",
                            it.bg, it.color
                          )}>
                            {it.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
                          <span className="text-[11px] font-bold text-muted-foreground/70 flex items-center gap-1.5 whitespace-nowrap">
                            <Calendar className="size-3.5" /> {formatCivilDateTime(it.date || it.startDate, it.type === 'RECURRING' ? null : it.createdAt)}
                          </span>
                          <span className="text-[10px] uppercase font-black tracking-widest text-muted-foreground/30 flex items-center gap-1 whitespace-nowrap">
                            • {pdfStatusLabel(it.status)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right sm:text-right border-t sm:border-none pt-3 sm:pt-0 mt-1 sm:mt-0 flex justify-between sm:block items-center">
                      <p className="sm:hidden text-[9px] font-black uppercase tracking-widest text-muted-foreground/40">Monto Total</p>
                      <p className={cn(
                        "text-[16px] sm:text-[18px] font-black tabular-nums tracking-tighter", 
                        (it.type === 'INVOICE' || 
                         it.type === 'CREDIT_NOTE' || 
                         (it.type === 'PAYMENT' && it.reference?.startsWith('DEV-'))) 
                          ? 'text-rose-500' 
                          : (it.type === 'PAYMENT' || it.type === 'RETURN')
                            ? 'text-emerald-500'
                            : 'text-muted-foreground/50'
                      )}>
                        {/* 
                          Facturas / Devolución Pagada / Pago NC: (+)
                          Pagos / NC Emitida / Devolución Pendiente: (-)
                          Cotizaciones / Órdenes / Recurrentes: (Sin Signo)
                        */}
                        {
                          (it.type === 'INVOICE' || 
                           it.type === 'CREDIT_NOTE' || 
                           (it.type === 'PAYMENT' && it.reference?.startsWith('DEV-'))) 
                          ? '-' 
                          : (it.type === 'PAYMENT' || it.type === 'RETURN')
                            ? '+'
                            : ''
                        }
                        {formatConvertedAmount(it.total, it.currency, it.exchangeRate)}
                      </p>
                    </div>
                  </div>
                ))}

                {!loading && transactions.length === 0 && (
                  <div className="text-center py-20 bg-card/50 rounded-[40px] border border-dashed border-border/60">
                    <History className="size-10 text-muted-foreground/20 mx-auto mb-4" />
                    <p className="text-sm font-bold text-muted-foreground/40 italic">No se encontraron transacciones en el registro fiscal de este cliente.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

// Internal reusable icon hook substitute for missing Lucide icon in interface
function UserPlus(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" x2="19" y1="8" y2="14" />
      <line x1="22" x2="16" y1="11" y2="11" />
    </svg>
  );
}
