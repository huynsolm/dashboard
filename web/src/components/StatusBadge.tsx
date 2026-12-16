import { STATUS_ICON, STATUS_LABEL } from '../labels';
import type { DisplayStatus } from '../types';

export function StatusBadge({ status }: { status: DisplayStatus }) {
  return (
    <span className={`badge st-${status}`}>
      <span aria-hidden="true">{STATUS_ICON[status]}</span> {STATUS_LABEL[status]}
    </span>
  );
}
