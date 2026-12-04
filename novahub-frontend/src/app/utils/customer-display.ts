import { normalizeSearchText } from './searchText';

type CustomerIdentity = {
  name?: string | null;
  companyName?: string | null;
  type?: string | null;
  code?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  email?: string | null;
  phone?: string | null;
  contactPhone?: string | null;
  taxId?: string | null;
  ruc?: string | null;
  contacts?: Array<{ name?: string | null }> | null;
};

const clean = (value?: string | null) => String(value || '').trim();
const isCompany = (customer?: CustomerIdentity | null) => Boolean(customer && (
  String(customer.type || '').toUpperCase() === 'COMPANY' || clean(customer.companyName)
));

export function getCustomerDisplayName(customer?: CustomerIdentity | null): string {
  if (!customer) return '';
  return isCompany(customer)
    ? clean(customer.companyName) || clean(customer.name)
    : clean(customer.name) || clean(customer.companyName);
}

/** Nombre de la persona asociada al registro de empresa, no el contacto relacionado. */
export function getCustomerDisplaySubtitle(customer?: CustomerIdentity | null): string {
  if (!customer || !isCompany(customer)) return '';
  const name = clean(customer.name);
  return name && normalizeSearchText(name) !== normalizeSearchText(getCustomerDisplayName(customer)) ? name : '';
}

export function getCustomerPickerDescription(customer?: CustomerIdentity | null): string {
  if (!customer) return '';
  const displayName = normalizeSearchText(getCustomerDisplayName(customer));
  const contacts = [
    getCustomerDisplaySubtitle(customer),
    clean(customer.contactName),
    ...(customer.contacts || []).map((contact) => clean(contact.name)),
  ].filter((name, index, values) => name
    && normalizeSearchText(name) !== displayName
    && values.findIndex((value) => normalizeSearchText(value) === normalizeSearchText(name)) === index);
  const phone = clean(customer.phone || customer.contactPhone);
  return [
    contacts.length ? contacts.join(' · ') : '',
    customer.code ? `[${clean(customer.code)}]` : '',
    phone,
  ].filter(Boolean).join(' · ');
}

export function customerMatchesSearch(customer: CustomerIdentity, search: string): boolean {
  const query = normalizeSearchText(search);
  if (!query) return true;
  return [
    customer.name,
    customer.companyName,
    customer.contactName,
    customer.email,
    customer.contactEmail,
    customer.phone,
    customer.contactPhone,
    customer.code,
    customer.taxId,
    customer.ruc,
    ...(customer.contacts || []).map((contact) => contact.name),
  ].some((value) => normalizeSearchText(value).includes(query));
}
