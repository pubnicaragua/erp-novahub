import * as React from 'react';
import { Minus, Plus } from 'lucide-react';

import { getCurrencyDecimalPlaces } from '../../utils/currency';
import {
  formatGroupedNumericInput,
  getGroupedNumericCaretPosition,
  parseGroupedNumericEdit,
  parseGroupedNumericInput,
} from '../../utils/numericInput';
import { resolveNumberInputStep } from '../../utils/inputStep';
import { cn } from './utils';
import { inputBaseClassName, inputStateClassName } from './inputStyles';

export type NumericFieldKind = 'integer' | 'decimal' | 'currency';

type FormattedNumericInputProps = Omit<React.ComponentProps<'input'>, 'type' | 'onChange'> & {
  currencyPrecision?: boolean;
  numericKind?: NumericFieldKind;
  type?: 'number';
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  step?: string | number;
  showStepper?: boolean;
  clampToMin?: boolean;
  stepperWrapperClassName?: string;
};

function countMeaningfulCharacters(value: string): number {
  return [...value].filter((character) => character !== ',').length;
}

function createCanonicalInputEvent<T extends React.SyntheticEvent<HTMLInputElement>>(
  event: T,
  value: string,
  name?: string,
): T {
  const input = event.currentTarget;
  const canonicalInput = new Proxy(input, {
    get(target, property) {
      if (property === 'value') return value;
      if (property === 'name') return name || '';
      const result = Reflect.get(target, property, target);
      return typeof result === 'function' ? result.bind(target) : result;
    },
  });

  return new Proxy(event, {
    get(target, property, receiver) {
      if (property === 'target' || property === 'currentTarget') return canonicalInput;
      return Reflect.get(target, property, receiver);
    },
  }) as T;
}

function validateNumericValue(
  value: string,
  kind: NumericFieldKind,
  min: string | number | undefined,
  max: string | number | undefined,
  step: string | number | undefined,
): string {
  if (!value || value === '-') return '';

  const number = Number(value);
  if (!Number.isFinite(number)) return 'Ingrese un número válido.';
  if (kind === 'integer' && !Number.isInteger(number)) return 'Ingrese una cantidad entera.';

  const minimum = min === undefined ? undefined : Number(min);
  const maximum = max === undefined ? undefined : Number(max);
  if (minimum !== undefined && Number.isFinite(minimum) && number < minimum) {
    return `El valor mínimo es ${minimum}.`;
  }
  if (maximum !== undefined && Number.isFinite(maximum) && number > maximum) {
    return `El valor máximo es ${maximum}.`;
  }

  if (step !== undefined && String(step) !== 'any') {
    const stepValue = Number(step);
    const base = Number.isFinite(minimum) ? minimum : 0;
    if (Number.isFinite(stepValue) && stepValue > 0) {
      const steps = (number - base) / stepValue;
      if (Math.abs(steps - Math.round(steps)) > 1e-8) {
        return `Ingrese un valor en incrementos de ${stepValue}.`;
      }
    }
  }

  return '';
}

export const FormattedNumericInput = React.forwardRef<HTMLInputElement, FormattedNumericInputProps>(
  ({
    value,
    defaultValue,
    onChange,
    onBlur,
    onFocus,
    onWheel,
    onInvalid,
    type: _type,
    currencyPrecision,
    numericKind,
    step,
    min,
    max,
    name,
    form,
    inputMode,
    className,
    showStepper,
    clampToMin,
    stepperWrapperClassName,
    'aria-invalid': ariaInvalid,
    ...props
  }, forwardedRef) => {
    const kind: NumericFieldKind = numericKind
      ?? (currencyPrecision ? 'currency' : step === undefined || Number(step) === 1 ? 'integer' : 'decimal');
    const maxFractionDigits = kind === 'integer'
      ? 0
      : kind === 'currency'
        ? getCurrencyDecimalPlaces()
        : 10;
    const resolvedStep = resolveNumberInputStep('number', step, currencyPrecision);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const focusedRef = React.useRef(false);
    const pendingCaretRef = React.useRef<number | null>(null);
    const controlled = value !== undefined;
    const externalValue = value !== undefined ? value : defaultValue;
    const [uncontrolledValue, setUncontrolledValue] = React.useState(String(externalValue ?? ''));
    const canonicalValue = String(controlled ? value ?? '' : uncontrolledValue);
    const [draft, setDraft] = React.useState(() => formatGroupedNumericInput(canonicalValue, maxFractionDigits));
    const [inputError, setInputError] = React.useState('');
    const minimumFractionDigits = kind === 'currency' && !focusedRef.current ? maxFractionDigits : 0;
    const formattedValue = focusedRef.current
      ? draft
      : formatGroupedNumericInput(canonicalValue, maxFractionDigits, minimumFractionDigits);
    const parsedValue = parseGroupedNumericInput(formattedValue, maxFractionDigits);
    const canonicalFormValue = parsedValue ?? '';
    const minimum = min === undefined ? undefined : Number(min);

    const clampValueToMinimum = (candidate: string | null): string | null => {
      if (!clampToMin || !Number.isFinite(minimum)) return candidate;
      if (candidate === null) return candidate;
      if (candidate.trim() === '') return String(minimum);
      const numericValue = Number(candidate);
      return Number.isFinite(numericValue) && numericValue < minimum! ? String(minimum) : candidate;
    };

    React.useImperativeHandle(forwardedRef, () => inputRef.current as HTMLInputElement);

    React.useEffect(() => {
      if (!focusedRef.current) {
        const minimumDigits = kind === 'currency' ? maxFractionDigits : 0;
        setDraft(formatGroupedNumericInput(canonicalValue, maxFractionDigits, minimumDigits));
      }
    }, [canonicalValue, kind, maxFractionDigits]);

    React.useLayoutEffect(() => {
      const input = inputRef.current;
      if (input && pendingCaretRef.current !== null && focusedRef.current) {
        input.setSelectionRange(pendingCaretRef.current, pendingCaretRef.current);
        pendingCaretRef.current = null;
      }
    }, [draft]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget;
      const selectionStart = input.selectionStart ?? input.value.length;
      const { inputType, data } = event.nativeEvent as InputEvent;
      const isKeystroke = (inputType === 'insertText' && data?.length === 1)
        || inputType?.startsWith('delete');
      const parsedInput = parseGroupedNumericEdit(input.value, maxFractionDigits, Boolean(isKeystroke && parsedValue !== null));

      if (parsedInput === null) {
        setInputError('Use coma para separar miles y punto para los decimales.');
        input.setCustomValidity('Use coma para separar miles y punto para los decimales.');
        setDraft(input.value);
        return;
      }

      const parsed = kind === 'decimal' ? parsedInput : clampValueToMinimum(parsedInput) ?? parsedInput;
      input.setCustomValidity('');
      setInputError('');
      const formatted = formatGroupedNumericInput(parsed, maxFractionDigits);
      const meaningfulCharacters = countMeaningfulCharacters(input.value.slice(0, selectionStart));
      const caret = getGroupedNumericCaretPosition(formatted, meaningfulCharacters);
      if (formatted === draft) {
        input.value = formatted;
        const nextCaret = inputType === 'deleteContentForward' && formatted[caret] === ',' ? caret + 1 : caret;
        input.setSelectionRange(nextCaret, nextCaret);
      } else {
        pendingCaretRef.current = caret;
        setDraft(formatted);
      }
      if (kind === 'decimal' && clampToMin && !(Number(parsed) >= minimum!)) return;
      if (!controlled) setUncontrolledValue(parsed);
      onChange?.(createCanonicalInputEvent(event, parsed, name) as React.ChangeEvent<HTMLInputElement>);
    };

    const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => {
      focusedRef.current = true;
      const parsedInput = parseGroupedNumericInput(event.currentTarget.value, maxFractionDigits);
      const parsed = kind === 'decimal' ? parsedInput : clampValueToMinimum(parsedInput);
      const nextValue = parsed === null
        ? event.currentTarget.value
        : formatGroupedNumericInput(parsed, maxFractionDigits);
      setDraft(nextValue);
      onFocus?.(event);
    };

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      focusedRef.current = false;
      const parsedInput = parseGroupedNumericInput(event.currentTarget.value, maxFractionDigits);
      const clamped = clampValueToMinimum(parsedInput);
      const parsed = kind === 'decimal' && clampToMin && parsedInput !== null && !(Number(parsedInput) >= minimum!)
        ? canonicalValue
        : clamped;

      if (parsed !== null) {
        const message = validateNumericValue(parsed, kind, min, max, resolvedStep);
        setInputError(message);
        event.currentTarget.setCustomValidity(message);
        const minimumFractionDigits = kind === 'currency' ? maxFractionDigits : 0;
        setDraft(formatGroupedNumericInput(parsed, maxFractionDigits, minimumFractionDigits));
        if (!controlled) setUncontrolledValue(parsed);
        if (parsed !== canonicalValue) onChange?.(createCanonicalInputEvent(event, parsed, name) as React.ChangeEvent<HTMLInputElement>);
      } else {
        const message = 'Use coma para separar miles y punto para los decimales.';
        setInputError(message);
        event.currentTarget.setCustomValidity(message);
      }

      const canonicalValueForBlur = parsed ?? event.currentTarget.value;
      onBlur?.(createCanonicalInputEvent(event, canonicalValueForBlur, name));
    };

    const invalid = Boolean(ariaInvalid) || Boolean(inputError);
    const spinValue = canonicalFormValue && canonicalFormValue !== '-' && Number.isFinite(Number(canonicalFormValue))
      ? Number(canonicalFormValue)
      : undefined;
    const maximum = max === undefined ? undefined : Number(max);
    const stepNumber = step === undefined || String(step) === 'any' ? 1 : Number(step);
    const stepAmount = Number.isFinite(stepNumber) && stepNumber > 0 ? stepNumber : 1;
    const currentStepValue = spinValue ?? (Number.isFinite(minimum) ? minimum : 0);
    const disabled = Boolean(props.disabled || props.readOnly);
    const decreaseDisabled = disabled || (Number.isFinite(minimum) && currentStepValue <= minimum!);
    const increaseDisabled = disabled || (Number.isFinite(maximum) && currentStepValue >= maximum!);

    const adjustValue = (direction: -1 | 1) => {
      const input = inputRef.current;
      if (!input || disabled) return;
      const rawValue = parseGroupedNumericInput(input.value, maxFractionDigits);
      const current = rawValue && Number.isFinite(Number(rawValue))
        ? Number(rawValue)
        : kind === 'integer' && Number.isFinite(minimum) ? minimum! : 0;
      const next = current + direction * stepAmount;
      const bounded = Math.max(Number.isFinite(minimum) ? minimum! : -Infinity, Math.min(Number.isFinite(maximum) ? maximum! : Infinity, next));
      const normalized = kind === 'integer' ? String(Math.trunc(bounded)) : String(Number(bounded.toPrecision(12)));
      setDraft(normalized);
      setInputError('');
      input.setCustomValidity('');
      if (!controlled) setUncontrolledValue(normalized);
      const event = { currentTarget: input, target: input } as React.ChangeEvent<HTMLInputElement>;
      onChange?.(createCanonicalInputEvent(event, normalized, name));
    };

    const stepperCharacterCount = Math.max(1, formattedValue.length, formattedValue ? 0 : (props.placeholder?.length ?? 0));
    const inputElement = (
      <input
        {...props}
        ref={inputRef}
        type="text"
        data-slot="input"
        name={undefined}
        form={form}
        inputMode={inputMode ?? (kind === 'integer' ? 'numeric' : 'decimal')}
        role="spinbutton"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={spinValue}
        aria-invalid={invalid || undefined}
        value={formattedValue}
        style={showStepper ? { ...props.style, '--numeric-stepper-characters': stepperCharacterCount } as React.CSSProperties : props.style}
        onChange={handleChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onInvalid={onInvalid}
        onWheel={(event) => {
          if (document.activeElement === event.currentTarget) event.currentTarget.blur();
          onWheel?.(event);
        }}
        className={cn(
          inputBaseClassName,
          inputStateClassName,
          className,
          showStepper && 'numeric-stepper-input h-full w-full min-w-0 rounded-none border-0 bg-transparent px-1 py-0 text-center font-black tabular-nums text-foreground shadow-none focus-visible:border-transparent focus-visible:ring-0 disabled:opacity-100',
        )}
      />
    );

    return (
      <>
        {showStepper ? (
          <div data-slot="numeric-stepper" className={cn('grid h-10 w-full min-w-0 max-w-full items-stretch gap-0 overflow-hidden rounded-xl border border-primary/60 bg-primary/5 shadow-sm transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20', stepperWrapperClassName)}>
            <button data-quantity-stepper-button type="button" aria-label="Disminuir cantidad" title="Disminuir cantidad" onClick={() => adjustValue(-1)} disabled={decreaseDisabled} className="flex h-full w-full min-w-0 items-center justify-center rounded-none border-0 border-r border-primary/40 bg-primary/10 p-0 text-primary transition hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-muted-foreground">
              <Minus aria-hidden="true" className="size-4" />
            </button>
            {inputElement}
            <button data-quantity-stepper-button type="button" aria-label="Aumentar cantidad" title="Aumentar cantidad" onClick={() => adjustValue(1)} disabled={increaseDisabled} className="flex h-full w-full min-w-0 items-center justify-center rounded-none border-0 border-l border-primary/40 bg-primary/10 p-0 text-primary transition hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-muted-foreground">
              <Plus aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : inputElement}
        {name && (
          <input
            type="hidden"
            name={name}
            form={form}
            value={canonicalFormValue}
            disabled={props.disabled}
          />
        )}
        {inputError && <span className="sr-only" role="status">{inputError}</span>}
      </>
    );
  },
);

FormattedNumericInput.displayName = 'FormattedNumericInput';
