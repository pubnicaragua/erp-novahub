import { useEffect, useState } from 'react';
import { CheckDragEditor } from './CheckDragEditor';
import { Printer } from 'lucide-react';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { NativeSelect } from '../../organizacion/OrgBits';
import { toast } from '@/app/services/toast';
import { api } from '../../../services/api';
import { useTenantQuery } from '../../../hooks/useTenantQuery';
import { useEnabledTenantFeatures } from '../../../hooks/useEnabledTenantFeatures';
import type { PaymentMade } from '../../../types';
import dinicoLogo from '../../ventas/dinico/dinico-logo.png';
import { DINICO_FORMS_FEATURE, asDataUrl, printHtml } from '../../ventas/dinico/DinicoFormButton';
import { DEFAULT_FORM_SETTINGS, buildPrintDocument, buildTestSheet, type FormSettings } from '../../ventas/dinico/officialForms';
import { buildCheckPages, buildCheckPortrait, buildCheckFullPortrait, bankKeyOf, CHECK_DEFAULTS, CHECK_PORTRAIT, type CheckFormData } from './checkForms';
import bacLogo from './logo-bac.png';
import lafiseLogo from './logo-lafise.png';
import banproLogo from './logo-banpro.png';

const BANK_LOGOS = { BAC: bacLogo, LAFISE: lafiseLogo, BANPRO: banproLogo, OTRO: '' };
const STORAGE_KEY = 'nh-dinico-form3:check';
const accountingLinesOf = (journals: any[]): CheckFormData['lines'] => journals.flatMap((journal) => (journal.lines || []).map((row: any) => ({
  code: String(row.account?.code || ''), description: String(row.account?.name || row.description || ''), debit: Number(row.debit) || 0, credit: Number(row.credit) || 0,
})));

function readSettings(): FormSettings {
  try { return { ...DEFAULT_FORM_SETTINGS, ...CHECK_DEFAULTS, mode: 'DATA_ONLY', ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }; } catch { return { ...DEFAULT_FORM_SETTINGS, ...CHECK_DEFAULTS }; }
}

/** Reconstruye la hoja arrastrable cada vez que cambia algo de lo que se imprime. */
function CheckPreview({ signature, build, onMove }: { signature: string; build: () => Promise<string>; onMove: (part: string, dx: number, dy: number) => void }) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    let live = true;
    build().then((next) => { if (live) setHtml(next); }).catch((error) => toast.error(error instanceof Error ? error.message : 'No se pudo mostrar el cheque.'));
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return html ? <CheckDragEditor html={html} onMove={onMove} /> : <p className="text-xs text-muted-foreground">Preparando la hoja…</p>;
}

/** Cheque de un pago a proveedor hecho con método «Cheque»: toma banco, número, proveedor y asiento contable del pago. */
export function CheckFormButton({ payment }: { payment: PaymentMade }) {
  const enabled = useEnabledTenantFeatures().has(DINICO_FORMS_FEATURE);
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<FormSettings>(readSettings);
  const [concept, setConcept] = useState('');
  const [bankId, setBankId] = useState('');
  const isCheck = String(payment.method || '').toUpperCase() === 'CHECK';
  const active = enabled && isCheck;
  const banks = useTenantQuery(['cheque', 'bancos'], (signal) => api.get<any[]>('/bank-accounts', { signal }), { enabled: active && open });
  const journals = useTenantQuery(['cheque', 'asiento', payment.id], async (signal) => {
    const ids = [payment.id, payment.supplierInvoiceId].filter(Boolean) as string[];
    const found: any[] = [];
    for (const referenceId of ids) {
      const response: any = await api.get('/accounting/journals', { params: { referenceId, status: 'POSTED', page: 1, pageSize: 20 }, signal });
      found.push(...((response?.data ?? response) || []));
    }
    return found.filter((journal) => /PAYMENT/.test(String(journal.referenceType || '')));
  }, { enabled: active && open });
  if (!active) return null;

  const bankList: any[] = Array.isArray(banks.data) ? banks.data : (banks.data as any)?.data || [];
  const bank = bankList.find((item) => item.id === (bankId || payment.bankAccountId));
  const set = (change: Partial<FormSettings>) => setSettings((current) => ({ ...current, ...change }));
  const num = (key: 'widthMm' | 'heightMm' | 'offsetXMm' | 'offsetYMm', text: string) => (
    <label className="block text-xs font-semibold">{text}
      <Input type="number" step="0.5" value={settings[key]} onChange={(event) => set({ [key]: Number(event.target.value) } as Partial<FormSettings>)} className="mt-1 h-9" />
    </label>
  );

  const buildHtml = async (forEditor = false) => {
    if (!bank) throw new Error('Elige la cuenta bancaria del cheque.');
    {
      const full = settings.mode === 'FULL';
      const key = bankKeyOf(bank.bankName);
      const amount = Number(payment.amount) || 0;
      const entry = accountingLinesOf(journals.data || []);
      const data: CheckFormData = {
        number: String(payment.reference || payment.number || ''),
        payee: payment.supplier?.name || '',
        amount, currency: payment.currency || 'NIO', date: String(payment.date || '').slice(0, 10), place: 'Managua',
        bank: { key, name: bank.bankName, account: bank.accountNumber },
        concept: concept.trim() || payment.notes || (payment.supplierInvoice?.number ? `Pago de factura ${payment.supplierInvoice.number}` : ''),
        lines: entry.length ? entry : [{ code: '', description: `Cuentas por pagar · ${payment.supplier?.name || ''}`, debit: amount, credit: 0 }, { code: '', description: `${bank.bankName} ${bank.accountNumber}`, debit: 0, credit: amount }],
      };
      if (forEditor) {
        const flat = { ...settings, widthMm: CHECK_PORTRAIT.width, heightMm: CHECK_PORTRAIT.height, pageHeightMm: undefined, rotation: 0 as const, rotate180: false, offsetXMm: 0, offsetYMm: 0 };
        return buildPrintDocument(buildCheckPortrait(data, settings.checkAdjust), flat, 'Cheque', CHECK_PORTRAIT);
      }
      const portrait = { ...settings, widthMm: CHECK_PORTRAIT.width, heightMm: CHECK_PORTRAIT.height, pageHeightMm: undefined };
      if (!full) return buildPrintDocument(buildCheckPortrait(data, settings.checkAdjust), portrait, `Cheque ${data.number}`, CHECK_PORTRAIT);
      const dinico = await asDataUrl(dinicoLogo);
      const logo = BANK_LOGOS[key] ? await asDataUrl(BANK_LOGOS[key]) : '';
      return buildPrintDocument(buildCheckFullPortrait(data, logo, dinico, settings.checkAdjust), portrait, `Cheque ${data.number}`, CHECK_PORTRAIT);
    }
  };
  const printTest = () => {
    const w = CHECK_PORTRAIT.width;
    const h = CHECK_PORTRAIT.height;
    printHtml(buildPrintDocument([buildTestSheet(w, h)], { ...settings, widthMm: w, heightMm: h, pageHeightMm: undefined }, 'Hoja de prueba', { width: w, height: h }));
  };
  // La hoja se muestra sin giro ni corrimiento general, para que arrastrar a la derecha sea mover a la derecha.
  const movePart = (part: string, dx: number, dy: number) => setSettings((current) => {
    const before = current.checkAdjust?.[part];
    const round = (mm: number) => Math.round(mm * 10) / 10;
    const next = { ...current, checkAdjust: { ...current.checkAdjust, [part]: { x: round((before?.x || 0) + dx), y: round((before?.y || 0) + dy) } } };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  });
  const print = async () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      printHtml(await buildHtml());
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo preparar el cheque.');
    }
  };

  return (
    <>
      <Button type="button" variant="outline" className="gap-2 rounded-xl text-xs" onClick={() => setOpen(true)} data-no-action-lock><Printer className="size-3.5" aria-hidden="true" />Imprimir cheque</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] !max-w-2xl overflow-y-auto" data-no-action-lock>
          <DialogHeader>
            <DialogTitle>Cheque {payment.reference || payment.number}</DialogTitle>
            <DialogDescription>Pagar a {payment.supplier?.name || 'el proveedor'}. En la ventana de impresión usa márgenes «Ninguno» y escala 100 %.</DialogDescription>
          </DialogHeader>
          <label className="block text-xs font-semibold">Cuenta del cheque
            <NativeSelect value={bankId || payment.bankAccountId || ''} onChange={(event) => setBankId(event.target.value)} className="mt-1 h-9">
              <option value="">Elige la cuenta</option>{bankList.map((item) => <option key={item.id} value={item.id}>{item.bankName} · {item.accountNumber}</option>)}
            </NativeSelect>
          </label>
          <label className="block text-xs font-semibold">Concepto de pago <span className="font-normal text-muted-foreground">(un párrafo de hasta 6 renglones; la letra se ajusta sola)</span>
            <Textarea rows={5} value={concept} onChange={(event) => setConcept(event.target.value)} placeholder={payment.notes || (payment.supplierInvoice?.number ? `Pago de factura ${payment.supplierInvoice.number}` : 'Escribe el concepto')} className="mt-1" />
          </label>
          <p className="text-xs text-muted-foreground">{journals.isLoading ? 'Buscando el asiento del pago…' : (journals.data?.length ? 'Las cuentas, el debe y el haber salen del asiento del pago.' : 'Este pago aún no tiene asiento: se imprimen las dos líneas básicas sin código.')}</p>
          <label className="block text-xs font-semibold">Qué se imprime
            <NativeSelect value={settings.mode} onChange={(event) => set({ mode: event.target.value as FormSettings['mode'] })} className="mt-1 h-9">
              <option value="DATA_ONLY">Solo los datos, sobre el cheque ya impreso</option>
              <option value="FULL">Diseño completo con el color del banco (no sirve para cobrar)</option>
            </NativeSelect>
          </label>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Arrastre con el mouse cada dato hasta su lugar. Se guarda solo.</p>
            {bank ? <CheckPreview signature={JSON.stringify([bank.id, concept, settings.checkAdjust, journals.data?.length])} build={() => buildHtml(true)} onMove={movePart} /> : <p className="text-xs text-muted-foreground">Elija la cuenta del cheque para ver la hoja.</p>}
            <Button type="button" variant="outline" size="sm" onClick={() => { const next = { ...settings, checkAdjust: undefined }; setSettings(next); localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); }}>Volver a las posiciones originales</Button>
          </div>
          <details className="rounded-xl border p-3">
          <summary className="cursor-pointer text-xs font-bold">Opciones de impresora (solo si hace falta)</summary>
          <div className="mt-2 space-y-3">
          <div className="grid grid-cols-2 gap-3">{num('widthMm', 'Ancho del papel (mm)')}{num('heightMm', 'Alto del papel (mm)')}{num('offsetXMm', 'Mover a la derecha (mm)')}{num('offsetYMm', 'Mover hacia abajo (mm)')}</div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold">Hoja que espera la impresora
              <NativeSelect value={settings.freePaper ? 'FREE' : settings.pageHeightMm ? 'SHEET' : 'FORM'} onChange={(event) => set({ freePaper: event.target.value === 'FREE', pageHeightMm: event.target.value === 'SHEET' ? 279 : undefined })} className="mt-1 h-9">
                <option value="FORM">Solo el formulario</option><option value="SHEET">Hoja continua de 11 pulgadas</option><option value="FREE">La elijo en la ventana de impresión</option>
              </NativeSelect>
            </label>
            <label className="block text-xs font-semibold">Formulario en la hoja
              <NativeSelect value={String(settings.slot ?? 0)} onChange={(event) => set({ slot: Number(event.target.value) as 0 | 1 })} className="mt-1 h-9" disabled={!settings.pageHeightMm}>
                <option value="0">El de arriba</option><option value="1">El de abajo</option>
              </NativeSelect>
            </label>
          </div>
          <label className="block text-xs font-semibold">Giro al imprimir
            <NativeSelect value={String(settings.rotation ?? (settings.rotate180 ? 180 : 0))} onChange={(event) => set({ rotation: Number(event.target.value) as 0 | 90 | 180 | 270, rotate180: Number(event.target.value) === 180 })} className="mt-1 h-9">
              <option value="0">Sin giro</option><option value="90">Girar 90°</option><option value="180">Girar 180° (si sale al revés)</option><option value="270">Girar 270°</option>
            </NativeSelect>
          </label>
          <Button type="button" variant="outline" size="sm" onClick={printTest}>Hoja de prueba</Button>
          </div>
          </details>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button type="button" onClick={() => void print()}>Imprimir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
