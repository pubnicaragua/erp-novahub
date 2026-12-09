export type ThermalPaymentTicket = {
  number?: string | null;
  date?: string | null;
  customerName: string;
  documentLabel: string;
  amount: number;
  currency?: string | null;
  method?: string | null;
  reference?: string | null;
  notes?: string | null;
  payments?: Array<{ method?: string | null; amount?: number | string | null; reference?: string | null }>;
};

const ESC = 0x1b;
const GS = 0x1d;
const utf8 = new TextEncoder();
const SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];
const CHARACTERISTIC_UUIDS = [
  '00002af1-0000-1000-8000-00805f9b34fb',
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '0000fee8-0000-1000-8000-00805f9b34fb',
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
];

const ascii = (value: unknown) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\x20-\x7e]/g, '?');

const wrap = (value: unknown, width = 32) => {
  const words = ascii(value).trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const chunks = word.match(new RegExp(`.{1,${width}}`, 'g')) || [''];
    for (const chunk of chunks) {
      if (!line) line = chunk;
      else if (`${line} ${chunk}`.length <= width) line += ` ${chunk}`;
      else { lines.push(line); line = chunk; }
    }
  }
  if (line) lines.push(line);
  return lines;
};

const money = (amount: number, currency: string) => `${currency} ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount) || 0)}`;
const line = (value: string) => `${value}\n`;

export function normalizeThermalTicketCopies(value: unknown): number {
  return Math.max(1, Math.min(99, Math.floor(Number(value) || 1)));
}

export function buildThermalPaymentTicket(ticket: ThermalPaymentTicket, copies = 1): Uint8Array {
  const currency = ascii(ticket.currency || 'NIO');
  const amount = Number(ticket.amount) || 0;
  const rows = ticket.payments?.length ? ticket.payments : [{ method: ticket.method, amount, reference: ticket.reference }];
  const bytes: number[] = [];
  const append = (value: string) => bytes.push(...utf8.encode(value));
  const divider = '-'.repeat(32);
  for (let copy = 0; copy < normalizeThermalTicketCopies(copies); copy += 1) {
    bytes.push(ESC, 0x40, ESC, 0x61, 0x01, ESC, 0x45, 0x01);
    append(line('COMPROBANTE DE PAGO'));
    bytes.push(ESC, 0x45, 0x00, ESC, 0x61, 0x00);
    append(line(divider));
    append(line(`Recibo: ${ascii(ticket.number || 'Pago')}`));
    append(line(`Fecha: ${ascii(ticket.date || 'No indicada')}`));
    append(line('Cliente:'));
    for (const customerLine of wrap(ticket.customerName)) append(line(customerLine));
    append(line(`Aplicado a: ${ascii(ticket.documentLabel)}`));
    append(line(divider));
    for (const payment of rows) {
      append(line(`${ascii(payment.method || ticket.method || 'Pago')}: ${money(Number(payment.amount) || 0, currency)}`));
      if (payment.reference || ticket.reference) append(line(`Ref: ${ascii(payment.reference || ticket.reference)}`));
    }
    append(line(divider));
    bytes.push(ESC, 0x45, 0x01);
    append(line(`TOTAL: ${money(amount, currency)}`));
    bytes.push(ESC, 0x45, 0x00);
    if (ticket.notes) {
      append(line(divider));
      append(line('Notas:'));
      for (const noteLine of wrap(ticket.notes)) append(line(noteLine));
    }
    append(line(divider));
    bytes.push(ESC, 0x61, 0x01);
    append(line('Gracias por su pago'));
    bytes.push(ESC, 0x61, 0x00, 0x0a, 0x0a, 0x0a, GS, 0x56, 0x00);
  }
  return new Uint8Array(bytes);
}

async function writeBluetoothLowEnergy(ticketBytes: Uint8Array) {
  const bluetooth = (navigator as any).bluetooth;
  const device = await bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICE_UUIDS });
  if (!device.gatt) throw new Error('La impresora no expone un servicio Bluetooth LE accesible desde el navegador.');
  const server = await device.gatt.connect();
  try {
    let characteristic: any = null;
    for (const serviceUuid of SERVICE_UUIDS) {
      try {
        const service = await server.getPrimaryService(serviceUuid);
        const characteristics = await service.getCharacteristics();
        characteristic = characteristics.find((item: any) => item.properties?.writeWithoutResponse || item.properties?.write)
          || null;
        if (characteristic) break;
        for (const characteristicUuid of CHARACTERISTIC_UUIDS) {
          try { characteristic = await service.getCharacteristic(characteristicUuid); break; } catch { /* try the next common printer characteristic */ }
        }
        if (characteristic) break;
      } catch { /* try the next common printer service */ }
    }
    if (!characteristic) throw new Error('El dispositivo no ofrece un canal de impresión ESC/POS conocido. Usa la alternativa PDF.');
    const chunkSize = 20;
    for (let offset = 0; offset < ticketBytes.length; offset += chunkSize) {
      const chunk = ticketBytes.slice(offset, offset + chunkSize);
      if (characteristic.properties?.writeWithoutResponse && characteristic.writeValueWithoutResponse) {
        await characteristic.writeValueWithoutResponse(chunk);
      } else if (characteristic.writeValueWithResponse) {
        await characteristic.writeValueWithResponse(chunk);
      } else if (characteristic.writeValue) {
        await characteristic.writeValue(chunk);
      } else {
        throw new Error('El servicio Bluetooth de la impresora no permite enviar el ticket.');
      }
    }
  } finally {
    if (device.gatt?.connected) device.gatt.disconnect();
  }
}

async function writeSerial(ticketBytes: Uint8Array) {
  const serial = (navigator as any).serial;
  if (!serial?.requestPort) {
    throw new Error('Este navegador no ofrece Web Serial. Usa Bluetooth LE o imprime desde PDF.');
  }
  const port = await serial.requestPort();
  await port.open({ baudRate: 9600 });
  try {
    const writer = port.writable.getWriter();
    try { await writer.write(ticketBytes); }
    finally { writer.releaseLock(); }
  } finally {
    await port.close();
  }
}

export async function printThermalPaymentTicket(
  ticket: ThermalPaymentTicket,
  copies = 1,
): Promise<void> {
  if (!window.isSecureContext) throw new Error('La impresión directa necesita HTTPS o localhost.');
  const bytes = buildThermalPaymentTicket(ticket, copies);
  const bluetooth = (navigator as any).bluetooth;
  const serial = (navigator as any).serial;
  if (bluetooth?.requestDevice) {
    try {
      return await writeBluetoothLowEnergy(bytes);
    } catch (bluetoothError) {
      if (!serial?.requestPort) throw bluetoothError;
      try {
        return await writeSerial(bytes);
      } catch (serialError) {
        if (serialError instanceof DOMException && serialError.name === 'SecurityError') {
          throw new Error('No se pudo abrir la búsqueda alternativa de impresoras. Reintenta o imprime desde PDF.');
        }
        throw serialError;
      }
    }
  }
  if (serial?.requestPort) return writeSerial(bytes);
  throw new Error('Este navegador no ofrece una conexión Bluetooth compatible. Puedes imprimir desde PDF.');
}
