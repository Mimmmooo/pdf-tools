import type { ReactNode } from "react";

/** A setting's name and explanation, with its control on the right. */
export function SettingRow({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="setting-row">
      <span className="setting-text">
        <strong>{title}</strong>
        {hint && <span>{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="toggle"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

export function Choice<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <select
      className="text-input"
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {options.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
}
