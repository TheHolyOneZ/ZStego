import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

interface EmptyProps {
  icon: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  tone?: 'plain' | 'danger';
}

export function Empty({ icon, title, children, action, tone = 'plain' }: EmptyProps) {
  return (
    <div className={`empty empty-${tone}`}>
      <span className="empty-tile">
        <Icon name={icon} size={20} />
      </span>
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}
