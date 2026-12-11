import { useId, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Icon } from './Icon';

interface FieldShellProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  aside?: ReactNode;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}

export function FieldShell({ label, hint, error, aside, children }: FieldShellProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || hint;
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        {aside}
      </div>
      {children(id, note ? noteId : undefined)}
      {note && (
        <p id={noteId} className={`field-note ${error ? 'is-error' : ''}`}>
          {error ? <Icon name="alert" size={14} /> : null}
          <span>{note}</span>
        </p>
      )}
    </div>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  error?: string | null;
  aside?: ReactNode;
  mono?: boolean;
}

export function TextField({ label, value, onChange, hint, error, aside, mono, className = '', ...rest }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} aside={aside}>
      {(id, describedBy) => (
        <input
          id={id}
          className={`well ${mono ? 'mono' : ''} ${error ? 'is-invalid' : ''} ${className}`}
          value={value}
          aria-invalid={!!error || undefined}
          aria-describedby={describedBy}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
          {...rest}
        />
      )}
    </FieldShell>
  );
}

export function PasswordField({ label, value, onChange, hint, error, aside, className = '', ...rest }: TextFieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <FieldShell label={label} hint={hint} error={error} aside={aside}>
      {(id, describedBy) => (
        <div className="well-wrap">
          <input
            id={id}
            type={shown ? 'text' : 'password'}
            className={`well well-with-button ${error ? 'is-invalid' : ''} ${className}`}
            value={value}
            aria-invalid={!!error || undefined}
            aria-describedby={describedBy}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
            {...rest}
          />
          <button
            type="button"
            className="well-button"
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          >
            <Icon name={shown ? 'eyeOff' : 'eye'} />
          </button>
        </div>
      )}
    </FieldShell>
  );
}

interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  aside?: ReactNode;
}

export function TextArea({ label, value, onChange, hint, aside, className = '', ...rest }: TextAreaProps) {
  return (
    <FieldShell label={label} hint={hint} aside={aside}>
      {(id, describedBy) => (
        <textarea
          id={id}
          className={`well well-area ${className}`}
          value={value}
          aria-describedby={describedBy}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          {...rest}
        />
      )}
    </FieldShell>
  );
}
