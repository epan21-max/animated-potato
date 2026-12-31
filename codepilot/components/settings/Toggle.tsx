"use client";

import { Switch } from "@/components/ui/switch";

interface Props {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}

/** Labelled switch row fragment used inside SettingRow or inline. */
export function Toggle({ checked, disabled, onChange, label }: Props) {
  return <Switch checked={checked} disabled={disabled} aria-label={label} onCheckedChange={onChange} />;
}
