/** Small reusable UI pieces. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { formatUK, parseUK } from '../core/dates';
import { goBack } from '../router';

/** A screen's top bar with an optional back button and right-hand action. */
export function Header(props: { title: string; back?: boolean; action?: ComponentChildren }) {
  return (
    <header class="topbar">
      {props.back ? (
        <button class="icon-btn" aria-label="Back" onClick={() => goBack()}>
          ←
        </button>
      ) : (
        <span class="topbar-spacer" />
      )}
      <h1>{props.title}</h1>
      <span class="topbar-action">{props.action}</span>
    </header>
  );
}

/** Horizontal progress bar; turns amber when over 100%. */
export function Progress(props: { value: number; max: number; label?: string }) {
  const pct = props.max > 0 ? (props.value / props.max) * 100 : 0;
  return (
    <div class="progress" role="progressbar" aria-label={props.label} aria-valuenow={Math.round(pct)}>
      <div class={`progress-fill${pct > 100 ? ' over' : ''}`} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

/**
 * A text input for numbers. Uses a text field with a decimal keypad (rather than
 * type=number), so typing never gets "corrected" mid-entry.
 */
export function NumField(props: {
  label: string;
  value: string;
  onInput: (v: string) => void;
  suffix?: string;
  placeholder?: string;
  autoFocus?: boolean;
  id?: string;
  /** Small extra text after the label, e.g. "16%" of your day. */
  note?: string;
}) {
  return (
    <label class="field">
      <span class="field-label">{props.label}{props.note && <span class="field-note">{props.note}</span>}</span>
      <span class="field-row">
        <input
          id={props.id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={props.value}
          placeholder={props.placeholder}
          autoFocus={props.autoFocus}
          onInput={(e) => props.onInput((e.target as HTMLInputElement).value)}
        />
        {props.suffix && <span class="field-suffix">{props.suffix}</span>}
      </span>
    </label>
  );
}

export function TextField(props: {
  label: string;
  value: string;
  onInput: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <label class="field">
      <span class="field-label">{props.label}</span>
      <input
        type="text"
        value={props.value}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        onInput={(e) => props.onInput((e.target as HTMLInputElement).value)}
      />
    </label>
  );
}

/** A row of mutually exclusive buttons. */
export function Segmented<T extends string>(props: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div class="segmented" role="radiogroup">
      {props.options.map((o) => (
        <button
          type="button"
          role="radio"
          aria-checked={o.value === props.value}
          class={o.value === props.value ? 'on' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card(props: { children: ComponentChildren; class?: string }) {
  return <section class={`card ${props.class ?? ''}`}>{props.children}</section>;
}

/** Collapsible explanation box. */
export function Explainer(props: { title: string; children: ComponentChildren }) {
  return (
    <details class="explainer">
      <summary>{props.title}</summary>
      <div class="explainer-body">{props.children}</div>
    </details>
  );
}

/**
 * A date typed as DD/MM/YYYY (UK order, whatever the phone's settings).
 * Reports an ISO date when the text is a valid date (and not after `max`), otherwise ''.
 */
export function UKDateField(props: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  max?: string;
  submitLabel?: string;
}) {
  const [text, setText] = useState(props.value ? formatUK(props.value) : '');
  const iso = parseUK(text);
  const tooLate = !!(iso && props.max && iso > props.max);
  const showError = text.length >= 8 && (!iso || tooLate);

  function onInput(raw: string) {
    // Typing "120620" or "12062005" adds slashes automatically.
    let t = raw;
    if (/^\d{8}$/.test(raw)) t = `${raw.slice(0, 2)}/${raw.slice(2, 4)}/${raw.slice(4)}`;
    setText(t);
    const parsed = parseUK(t);
    if (!props.submitLabel) props.onChange(parsed && !(props.max && parsed > props.max) ? parsed : '');
  }

  return (
    <label class="field">
      <span class="field-label">{props.label}</span>
      <span class="field-row">
        <input type="text" inputMode="numeric" placeholder="DD/MM/YYYY" value={text}
          onInput={(e) => onInput((e.target as HTMLInputElement).value)} />
        {props.submitLabel && (
          <button type="button" class="btn small" disabled={!iso || tooLate} onClick={() => iso && props.onChange(iso)}>
            {props.submitLabel}
          </button>
        )}
      </span>
      {showError && <span class="muted">{tooLate ? "That's in the future." : 'Use DD/MM/YYYY, e.g. 01/06/2005.'}</span>}
    </label>
  );
}

/**
 * "Paste" for the AI reply boxes: reads the clipboard in one tap. Firefox shows its own
 * small "Paste" bubble to confirm. If the browser won't allow it, focuses the box instead.
 */
export function PasteButton(props: { onPaste: (text: string) => void; focusBox?: () => void }) {
  const [msg, setMsg] = useState('');
  return (
    <span class="paste-wrap">
      <button type="button" class="btn small paste-btn" onClick={async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text.trim()) { props.onPaste(text); setMsg(''); }
          else setMsg('Nothing copied yet.');
        } catch {
          props.focusBox?.();
          setMsg('Long-press the box and tap Paste.');
        }
      }}>Paste</button>
      {msg && <span class="muted small-note"> {msg}</span>}
    </span>
  );
}
