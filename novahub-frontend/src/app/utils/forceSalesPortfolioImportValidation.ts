const NICARAGUAN_TAX_ID_ERROR = 'Cédula inválida: usa el formato 001-010190-1000A o deja el campo vacío.';

export function validateNicaraguanCustomerTaxId(countryCode: unknown, taxId: unknown): string | null {
  const value = String(taxId ?? '').trim();
  if (!value || String(countryCode ?? '').trim().toUpperCase() !== 'NI') return null;

  const compact = value.replace(/[^0-9a-z]/gi, '').toUpperCase();
  return /^\d{13}[A-Z]$/.test(compact) ? null : NICARAGUAN_TAX_ID_ERROR;
}

type ImportErrorBody = {
  errors?: unknown;
  details?: unknown;
  message?: unknown;
};

const asTextList = (value: unknown): string[] => (
  Array.isArray(value) ? value.map(String).filter(Boolean) : []
);

export function getForceSalesImportErrorMessages(error: unknown): string[] {
  if (!error || typeof error !== 'object') return [];

  const value = error as {
    data?: unknown;
    response?: { data?: unknown };
    details?: unknown;
  };
  const data = value.data && typeof value.data === 'object' && !Array.isArray(value.data)
    ? value.data as ImportErrorBody
    : value.response?.data && typeof value.response.data === 'object' && !Array.isArray(value.response.data)
      ? value.response.data as ImportErrorBody
      : null;

  if (Array.isArray(data?.errors)) return asTextList(data.errors);
  if (Array.isArray(data?.details)) return asTextList(data.details);
  if (Array.isArray(data?.message)) return asTextList(data.message);
  if (Array.isArray(value.details)) return asTextList(value.details);
  return [];
}
