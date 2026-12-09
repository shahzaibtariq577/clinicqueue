import { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Props {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** For nested pages: a link back to the parent page. */
  back?: { to: string; label: string };
}

/** Title row at the top of every page: title, one-line help text, and the page's main actions. */
export default function PageHeader({ title, subtitle, actions, back }: Props) {
  return (
    <div className="page-header">
      <div className="page-header-text">
        {back && <Link className="page-back" to={back.to}>← {back.label}</Link>}
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}
