import * as React from "react";

import { cn } from "./utils";
import { inputBaseClassName, inputStateClassName } from "./inputStyles";
import { resolveNumberInputStep } from "../../utils/inputStep";
import { DateField } from "./DateField";
import { DateTimePickerField } from "./DateTimePickerField";
import { MonthField } from "./MonthField";
import { FormattedNumericInput, type NumericFieldKind } from "./FormattedNumericInput";

type InputProps = React.ComponentProps<"input"> & {
  currencyPrecision?: boolean;
  clearable?: boolean;
  numericKind?: NumericFieldKind;
  showStepper?: boolean;
  clampToMin?: boolean;
  stepperWrapperClassName?: string;
};

type SharedDateInputProps = {
  props: InputProps;
  type: 'date' | 'datetime-local' | 'month';
  forwardedRef: React.ForwardedRef<HTMLInputElement>;
};

function createInputChangeEvent(value: string, name?: string, id?: string) {
  const target = { value, name: name || '', id: id || '' } as HTMLInputElement;
  return { target, currentTarget: target } as unknown as React.ChangeEvent<HTMLInputElement>;
}

function createInputBlurEvent(value: string, name?: string, id?: string) {
  const target = { value, name: name || '', id: id || '' } as HTMLInputElement;
  return { target, currentTarget: target } as unknown as React.FocusEvent<HTMLInputElement>;
}

function SharedDateInput({ props, type, forwardedRef }: SharedDateInputProps) {
  const {
    className,
    value,
    defaultValue,
    onChange,
    onBlur,
    onClick,
    onFocus,
    onKeyDown,
    onKeyUp,
    onWheel,
    onInvalid,
    id,
    name,
    form,
    title,
    placeholder,
    disabled,
    readOnly,
    required,
    min,
    max,
    step,
    autoFocus,
    style,
    currencyPrecision: _currencyPrecision,
    ...rest
  } = props;
  const [uncontrolledValue, setUncontrolledValue] = React.useState(() => String(value ?? defaultValue ?? ''));
  const currentValue = String(value !== undefined ? value ?? '' : uncontrolledValue);
  const dateValue = type === 'date' && currentValue.includes('T') ? currentValue.slice(0, 10) : currentValue;
  const dataProps = Object.fromEntries(
    Object.entries(rest as Record<string, unknown>).filter(([key]) => key.startsWith('data-'))
  );
  const buttonProps = {
    ...dataProps,
    'data-slot': 'input',
    autoFocus,
    style,
    onClick: onClick ? (event: React.MouseEvent<HTMLButtonElement>) => onClick(event as unknown as React.MouseEvent<HTMLInputElement>) : undefined,
    onFocus: onFocus ? (event: React.FocusEvent<HTMLButtonElement>) => onFocus(event as unknown as React.FocusEvent<HTMLInputElement>) : undefined,
    onKeyDown: onKeyDown ? (event: React.KeyboardEvent<HTMLButtonElement>) => onKeyDown(event as unknown as React.KeyboardEvent<HTMLInputElement>) : undefined,
    onKeyUp: onKeyUp ? (event: React.KeyboardEvent<HTMLButtonElement>) => onKeyUp(event as unknown as React.KeyboardEvent<HTMLInputElement>) : undefined,
    onWheel: onWheel ? (event: React.WheelEvent<HTMLButtonElement>) => onWheel(event as unknown as React.WheelEvent<HTMLInputElement>) : undefined,
  } as React.ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>;
  const notifyChange = (nextValue: string) => {
    if (value === undefined) setUncontrolledValue(nextValue);
    onChange?.(createInputChangeEvent(nextValue, name, id));
    onBlur?.(createInputBlurEvent(nextValue, name, id));
  };
  const normalizedMin = typeof min === 'string' ? min : undefined;
  const normalizedMax = typeof max === 'string' ? max : undefined;
  const dateTimeStep = typeof step === 'number' ? step : Number(step || 60);
  const minuteStep = Number.isFinite(dateTimeStep) && dateTimeStep >= 60 ? Math.floor(dateTimeStep / 60) : 1;

  if (type === 'month') {
    return (
      <MonthField
        value={currentValue}
        onChange={notifyChange}
        placeholder={placeholder}
        className={className}
        disabled={disabled || readOnly}
        minMonth={normalizedMin}
        maxMonth={normalizedMax}
        id={id}
        title={title}
        ariaLabel={props['aria-label']}
        ariaRequired={required || props['aria-required'] === true || props['aria-required'] === 'true'}
        ariaInvalid={props['aria-invalid'] === true || props['aria-invalid'] === 'true'}
        ariaDescribedBy={props['aria-describedby']}
        name={name}
        form={form}
        required={required}
        clearable={props.clearable ?? true}
        buttonRef={forwardedRef as unknown as React.Ref<HTMLButtonElement>}
        buttonProps={buttonProps}
        onInvalid={onInvalid}
      />
    );
  }

  if (type === 'datetime-local') {
    return (
      <DateTimePickerField
        value={currentValue}
        onChange={notifyChange}
        placeholder={placeholder}
        className={className}
        disabled={disabled || readOnly}
        minDate={normalizedMin}
        maxDate={normalizedMax}
        id={id}
        title={title}
        ariaLabel={props['aria-label']}
        ariaRequired={required || props['aria-required'] === true || props['aria-required'] === 'true'}
        ariaInvalid={props['aria-invalid'] === true || props['aria-invalid'] === 'true'}
        ariaDescribedBy={props['aria-describedby']}
        name={name}
        form={form}
        required={required}
        buttonRef={forwardedRef as unknown as React.Ref<HTMLButtonElement>}
        buttonProps={buttonProps}
        onInvalid={onInvalid}
        minuteStep={minuteStep}
      />
    );
  }

  return (
    <DateField
      value={dateValue}
      onChange={notifyChange}
      placeholder={placeholder}
      className={className}
      disabled={disabled || readOnly}
      minDate={normalizedMin}
      maxDate={normalizedMax}
      id={id}
      title={title}
      ariaLabel={props['aria-label']}
      ariaRequired={required || props['aria-required'] === true || props['aria-required'] === 'true'}
      ariaInvalid={props['aria-invalid'] === true || props['aria-invalid'] === 'true'}
      ariaDescribedBy={props['aria-describedby']}
      name={name}
      form={form}
      required={required}
      clearable={props.clearable ?? true}
      buttonRef={forwardedRef as unknown as React.Ref<HTMLButtonElement>}
      buttonProps={buttonProps}
      onInvalid={onInvalid}
    />
  );
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, onClick, onWheel, currencyPrecision, numericKind, clearable, showStepper, clampToMin, stepperWrapperClassName, step, ...props }, ref) => {
    if (type === 'date' || type === 'datetime-local' || type === 'month') {
      return <SharedDateInput type={type} props={{ className, type, onClick, onWheel, currencyPrecision, numericKind, clearable, step, ...props }} forwardedRef={ref} />;
    }

    if (type === 'number' || (currencyPrecision && (type === undefined || type === 'text')) || props.inputMode === 'decimal') {
      return (
        <FormattedNumericInput
          {...props}
          ref={ref}
          className={className}
          currencyPrecision={currencyPrecision}
          numericKind={numericKind ?? (props.inputMode === 'decimal' ? 'decimal' : undefined)}
          showStepper={showStepper}
          clampToMin={clampToMin}
          stepperWrapperClassName={stepperWrapperClassName}
          step={step}
          onClick={onClick}
          onWheel={onWheel}
        />
      );
    }

    const opensNativePicker = type === 'date'
      || type === 'datetime-local'
      || type === 'month'
      || type === 'time'
      || type === 'week';

    return (
      <input
        type={type}
        ref={ref}
        data-slot="input"
        step={resolveNumberInputStep(type, step, currencyPrecision)}
          className={cn(
          inputBaseClassName,
          inputStateClassName,
          opensNativePicker && "cursor-pointer",
          className,
        )}
        onClick={(event) => {
          onClick?.(event);
          if (!opensNativePicker || event.currentTarget.disabled || event.currentTarget.readOnly) return;
          try {
            event.currentTarget.showPicker?.();
          } catch {
            // Older browsers open the native picker automatically on click.
          }
        }}
        onWheel={(event) => {
          // A focused number input uses the wheel as a spinner in Chromium and
          // Firefox. Blur it first so scrolling never changes a captured value.
          if (type === 'number' && document.activeElement === event.currentTarget) {
            event.currentTarget.blur();
          }
          onWheel?.(event);
        }}
        {...props}
      />
    );
  }
);

Input.displayName = "Input";

export const MIN_DECIMAL_QUANTITY = 0.000001;

type QuantityInputProps = Omit<InputProps, 'type' | 'min' | 'showStepper' | 'clampToMin'> & {
  min?: number | string;
};

export const QuantityInput = React.forwardRef<HTMLInputElement, QuantityInputProps>(
  ({ min, step, numericKind = Number(step) === 1 ? 'integer' : 'decimal', ...props }, ref) => {
    const minimum = numericKind === 'integer' ? 1 : MIN_DECIMAL_QUANTITY;
    const requestedMinimum = Number(min);
    const resolvedMinimum = Number.isFinite(requestedMinimum) ? Math.max(minimum, requestedMinimum) : minimum;

    return (
      <Input
        {...props}
        ref={ref}
        type="number"
        min={resolvedMinimum}
        numericKind={numericKind}
        step={step ?? (numericKind === 'integer' ? '1' : 'any')}
        showStepper
        clampToMin
      />
    );
  },
);

QuantityInput.displayName = 'QuantityInput';

export { Input };
