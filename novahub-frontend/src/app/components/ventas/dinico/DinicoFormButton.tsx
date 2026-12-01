import { useState } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { NativeSelect } from '../../organizacion/OrgBits';
import { toast } from '@/app/services/toast';
import { useEnabledTenantFeatures } from '../../../hooks/useEnabledTenantFeatures';
import logoUrl from './dinico-logo.png';
import {
  DEFAULT_FORM_SETTINGS, buildInvoicePages, buildNotePages, buildPrintDocument, buildReceiptPages,
  type FormSettings, type InvoiceFormData, type NoteFormData, type ReceiptFormData,
} from './officialForms';

export const DINICO_FORMS_FEATURE = 'SALES_DINICO_CASH_FORMS';

type Props = { className?: string } & ({ kind: 'invoice'; data: InvoiceFormData } | { kind: 'receipt'; data: ReceiptFormData } | { kind: 'note'; data: NoteFormData });

const storageKey = (kind: string) => `nh-dinico-form:${kind}`;
function readSettings(kind: string): FormSettings {
  try { return { ...DEFAULT_FORM_SETTINGS, ...JSON.parse(localStorage.getItem(storageKey(kind)) || '{}') }; } catch { return DEFAULT_FORM_SETTINGS; }
}

/** El logo viaja dentro del documento para que la impresión no dependa de la red. */
export async function asDataUrl(url: string) {
  const blob = await (await fetch(url)).blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo preparar el logo.'));
    reader.readAsDataURL(blob);
  });
}

export function printHtml(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.onload = () => {
    const target = frame.contentWindow;
    if (!target) return;
    target.addEventListener('afterprint', () => frame.remove());
    target.focus();
    target.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

export function DinicoFormButton(props: Props) {
  const enabled = useEnabledTenantFeatures().has(DINICO_FORMS_FEATURE);
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<FormSettings>(() => readSettings(props.kind));
  if (!enabled) return null;
  const title = props.kind === 'invoice' ? 'Factura oficial de caja' : props.kind === 'receipt' ? 'Recibo oficial de caja' : props.data.kind === 'credit' ? 'Nota de crédito oficial' : 'Nota de débito oficial';
  const set = (change: Partial<FormSettings>) => setSettings((current) => ({ ...current, ...change }));
  const number = (key: 'widthMm' | 'heightMm' | 'offsetXMm' | 'offsetYMm', text: string) => (
    <label className="block text-xs font-semibold">{text}
      <Input type="number" step="0.5" value={settings[key]} onChange={(event) => set({ [key]: Number(event.target.value) } as Partial<FormSettings>)} className="mt-1 h-9" />
    </label>
  );

  const print = async () => {
    if (!(settings.widthMm >= 100 && settings.widthMm <= 300 && settings.heightMm >= 80 && settings.heightMm <= 300)) { toast.error('Revisa el tamaño del papel en milímetros.'); return; }
    try {
      localStorage.setItem(storageKey(props.kind), JSON.stringify(settings));
      const full = settings.mode === 'FULL';
      const logo = full ? await asDataUrl(logoUrl) : '';
      const pages = props.kind === 'invoice' ? buildInvoicePages(props.data, full, settings, logo) : props.kind === 'receipt' ? buildReceiptPages(props.data, full, settings, logo) : buildNotePages(props.data, full, settings, logo);
      printHtml(buildPrintDocument(pages, settings, `${title} ${props.data.number}`));
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo preparar la impresión.');
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" className={props.className} onClick={() => setOpen(true)} data-no-action-lock>
        <Printer className="mr-1 size-3.5" aria-hidden="true" /> {title}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto" data-no-action-lock>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Formulario continuo de DINICO. En la ventana de impresión usa márgenes «Ninguno» y escala 100 %.</DialogDescription>
          </DialogHeader>
          <label className="block text-xs font-semibold">Qué se imprime
            <NativeSelect value={settings.mode} onChange={(event) => set({ mode: event.target.value as FormSettings['mode'] })} className="mt-1 h-9">
              <option value="DATA_ONLY">Solo los datos, sobre el formulario ya impreso</option>
              <option value="FULL">Formato completo, en papel en blanco</option>
            </NativeSelect>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {number('widthMm', 'Ancho del papel (mm)')}
            {number('heightMm', 'Alto del papel (mm)')}
            {number('offsetXMm', 'Mover a la derecha (mm)')}
            {number('offsetYMm', 'Mover hacia abajo (mm)')}
          </div>
          <label className="block text-xs font-semibold">Giro al imprimir
            <NativeSelect value={String(settings.rotation ?? (settings.rotate180 ? 180 : 0))} onChange={(event) => set({ rotation: Number(event.target.value) as 0 | 90 | 180 | 270, rotate180: Number(event.target.value) === 180 })} className="mt-1 h-9">
              <option value="0">Sin giro</option><option value="90">Girar 90°</option><option value="180">Girar 180° (si sale al revés)</option><option value="270">Girar 270°</option>
            </NativeSelect>
          </label>
          {settings.mode === 'FULL' && props.kind === 'invoice' && (
            <>
              <label className="block text-xs font-semibold">Cuentas bancarias del pie
                <Textarea rows={3} value={settings.bankAccounts} onChange={(event) => set({ bankAccounts: event.target.value })} placeholder="Escríbelas tal como están en su formulario y verifica cada número." className="mt-1" />
              </label>
              <label className="block text-xs font-semibold">Texto del pagaré (revísalo contra su formulario)
                <Textarea rows={4} value={settings.promissoryNote} onChange={(event) => set({ promissoryNote: event.target.value })} className="mt-1" />
              </label>
            </>
          )}
          <p className="text-xs text-muted-foreground">Estos ajustes se guardan en esta computadora.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={() => void print()}>Imprimir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
