import React from 'react';
import type { Currency } from '../../contexts/CurrencyContext';
import { formatExchangeRate, getCurrencySymbol } from '../../utils/currency';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { DEFAULT_EXCHANGE_RATE } from '../../utils/currency';

interface CurrencySelectorProps {
  value?: string;
  onChange: (currency: Currency) => void;
  baseCurrency?: string;
  exchangeRate?: number;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  hideLabel?: boolean;
  hideExchangeRate?: boolean;
  rateDecimals?: number;
}

/** Selector operativo: la tasa solo se consulta desde la configuración global. */
export function CurrencySelector({
  value,
  onChange,
  baseCurrency = 'NIO',
  exchangeRate = DEFAULT_EXCHANGE_RATE,
  label = 'Moneda',
  ariaLabel = label,
  disabled = false,
  className = '',
  hideLabel = false,
  hideExchangeRate = false,
  rateDecimals = 2,
}: CurrencySelectorProps) {
  const selected = String(value || baseCurrency).toUpperCase() === 'USD' ? 'USD' : 'NIO';
  const base = String(baseCurrency).toUpperCase() === 'USD' ? 'USD' : 'NIO';
  const safeRate = Number(exchangeRate) > 0 ? Number(exchangeRate) : DEFAULT_EXCHANGE_RATE;
  const rateText = selected === base
    ? `${formatExchangeRate(1, 1, rateDecimals)} · moneda base`
    : base === 'NIO'
      ? `1 $ = ${formatExchangeRate(safeRate, DEFAULT_EXCHANGE_RATE, rateDecimals)} C$`
      : `1 C$ = ${formatExchangeRate(1 / safeRate, 1, rateDecimals)} $`;

  return (
    <div className={className}>
      {!hideLabel && <label className="mb-1 block text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</label>}
      <Select
        value={selected}
        onValueChange={(nextValue) => onChange(nextValue === 'USD' ? 'USD' : 'NIO')}
      >
        <SelectTrigger size="sm" disabled={disabled} aria-label={ariaLabel} className="h-9 w-full max-w-full rounded-lg border-border bg-background px-2 text-xs font-bold uppercase">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="NIO">Córdoba ({getCurrencySymbol('NIO')})</SelectItem>
          <SelectItem value="USD">Dólar ({getCurrencySymbol('USD')})</SelectItem>
        </SelectContent>
      </Select>
      {!hideLabel && !hideExchangeRate && <p className="mt-1 text-[10px] text-muted-foreground">Tasa global aplicada: <span className="font-bold text-foreground">{rateText}</span></p>}
    </div>
  );
}
