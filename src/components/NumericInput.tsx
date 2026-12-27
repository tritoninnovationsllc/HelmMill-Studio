import React, { useEffect, useState } from 'react';

interface NumericInputProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
  className?: string;
  title?: string;
  ariaLabel?: string;
  /** Optional key that forces the draft text to reset when context changes (e.g. unit switch or selection change) */
  resetKey?: string;
}

/**
 * Controlled number input that keeps a local text draft while focused so users can
 * freely backspace, clear, and manually type values without premature min/max clamping.
 * Native spinner arrows continue to work immediately and respect min/max bounds.
 */
export function NumericInput({
  value,
  min,
  max,
  step,
  onCommit,
  className = '',
  title,
  ariaLabel,
  resetKey,
}: NumericInputProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => String(value));

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  useEffect(() => {
    setDraft(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const commitClamped = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      setDraft(String(value));
      return;
    }
    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);

    if (raw.trim() === '' || raw.endsWith('.') || raw === '-') {
      return;
    }
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed)) return;

    // Only emit live updates while typing when already inside valid bounds so
    // intermediate digits (e.g. typing "1", "12", "120") never snap back to min.
    if (parsed >= min && parsed <= max) {
      onCommit(parsed);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commitClamped(draft);
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setDraft(String(value));
      e.currentTarget.blur();
    }
  };

  const handleBlur = () => {
    setFocused(false);
    commitClamped(draft);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={focused ? draft : value}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      title={title}
      aria-label={ariaLabel}
      className={className}
    />
  );
}
