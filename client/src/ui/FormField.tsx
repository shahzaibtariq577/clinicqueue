import { cloneElement, isValidElement, ReactElement, ReactNode, useId } from 'react';

interface Props {
  label: string;
  /** Pass the same id you give to the input. If omitted, one is generated and given to the input. */
  htmlFor?: string;
  required?: boolean;
  optional?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}

/** Label + input + hint + inline error, with the right aria links. The child should be one input/select/textarea. */
export default function FormField({ label, htmlFor, required, optional, hint, error, children }: Props) {
  const auto = useId();
  const id = htmlFor ?? auto;
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined;

  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
      })
    : children;

  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
        {required && <span className="sr-only"> (required)</span>}
        {optional && <span className="opt"> (optional)</span>}
      </label>
      {child}
      {hint && !error && <div id={hintId} className="field-hint">{hint}</div>}
      {error && <div id={errId} className="field-error" role="alert">{error}</div>}
    </div>
  );
}
