"use client";

import { useId } from "react";

interface Props {
  label: string;
  description?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** Custom range slider with a value label and tick marks at the ends. */
export function Slider({ label, value, min, max, step, format, disabled, onChange }: Props) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex w-full min-w-[220px] max-w-[360px] items-center gap-3" data-testid={`slider-${label.toLowerCase().replace(/\W+/g, "-")}`}>
      <div className="relative flex-1">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))}
          className="slider-range relative z-10 h-5 w-full cursor-pointer appearance-none bg-transparent disabled:cursor-not-allowed disabled:opacity-50"
          style={{ ["--pct" as string]: `${pct}%` }}
        />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line">
          <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <output htmlFor={id} className="w-16 shrink-0 text-right font-mono text-[12.5px] tabular-nums text-ink-muted">
        {format ? format(value) : value}
      </output>
    </div>
  );
}
