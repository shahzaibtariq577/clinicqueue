import { STATUS_LABEL } from '../format';
import { VisitStatus } from '../types';

/** The status word is always printed, so colour is never the only signal. */
export default function StatusBadge({ status }: { status: VisitStatus }) {
  return <span className={`status ${status}`}>{STATUS_LABEL[status]}</span>;
}
