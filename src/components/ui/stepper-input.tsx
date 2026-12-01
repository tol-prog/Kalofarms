"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";

/**
 * A numeric field with +/- buttons AND a directly-editable number input,
 * for fast tally entry (egg counts, mortality, etc.) on mobile.
 *
 * `step` is the amount the +/- buttons move by (and, by default, the
 * native HTML `step` the typed value is validated against). Pass
 * `inputStep="any"` separately when a field should accept any typed
 * decimal (e.g. a fractional egg count) while the buttons still move by
 * whole numbers — without it, a mobile number keyboard rejects a typed
 * value like "1.5" against the default step of 1 with a native "please
 * enter a valid value" error, even though nothing stops `step` itself
 * from being a decimal too.
 */
export function StepperInput({
  name,
  defaultValue = 0,
  step = 1,
  inputStep,
  min = 0,
  label,
  danger = false,
}: {
  name: string;
  defaultValue?: number;
  step?: number;
  inputStep?: number | "any";
  min?: number;
  label?: string;
  danger?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const id = useId();

  function clamp(n: number) {
    return Number.isFinite(n) ? Math.max(n, min) : min;
  }

  return (
    <div>
      {label && (
        <label htmlFor={id} className="kf-label">
          {label}
        </label>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Decrease"
          onClick={() => setValue((v) => clamp(v - step))}
          className="shrink-0 w-9 h-9 rounded-md flex items-center justify-center border"
          style={{ borderColor: "var(--color-card-border)", background: "var(--color-badge-muted-bg)" }}
        >
          <Minus size={15} />
        </button>
        <input
          id={id}
          type="number"
          name={name}
          value={value}
          step={inputStep ?? step}
          min={min}
          onChange={(e) => setValue(clamp(e.target.valueAsNumber))}
          className="kf-input text-center font-semibold"
          style={danger && value > 0 ? { color: "var(--color-danger)" } : undefined}
        />
        <button
          type="button"
          aria-label="Increase"
          onClick={() => setValue((v) => clamp(v + step))}
          className="shrink-0 w-9 h-9 rounded-md flex items-center justify-center text-white"
          style={{ background: "var(--color-primary)" }}
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  );
}
