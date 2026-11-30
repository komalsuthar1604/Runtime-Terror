import { useId } from "react";

export function Field({ label, error, changed, options, multiline, hint, note, highlight,
  emptyOption = "Choose a document type", ...props }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, highlight && `${id}-complete`, note && `${id}-note`, error && `${id}-error`]
    .filter(Boolean).join(" ");
  const control = { ...props, id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy || undefined };
  return <div className={`field${highlight ? " needsInput" : ""}`}>
    <label htmlFor={id}>{label}</label>
    {options ? <select {...control}>
      {emptyOption && <option value="">{emptyOption}</option>}
      {Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select> : multiline ? <textarea {...control} rows={3} /> : <input {...control} />}
    {hint && <small id={`${id}-hint`}>{hint}</small>}
    {highlight && <small id={`${id}-complete`} className="pleaseComplete">Please complete</small>}
    {changed && <small className="change">You changed this</small>}
    {note && <small id={`${id}-note`} className="gentleNote">{note}</small>}
    {error && <small id={`${id}-error`} className="fieldError" role="alert">{error}</small>}
  </div>;
}

export function ErrorMessage({ children }) {
  return children ? <p className="notice danger" role="alert">{children}</p> : null;
}
