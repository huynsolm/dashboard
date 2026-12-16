import { recordOpen } from '../api';
import { LINK_TYPE_LABEL } from '../labels';
import type { LinkView } from '../types';
import { CopyButton } from './CopyButton';

export function ExternalLink({ link, className }: { link: LinkView; className?: string }) {
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      title={`${LINK_TYPE_LABEL[link.type]} · ${link.url}`}
      onClick={() => recordOpen(link.kind, link.id)}
    >
      {link.label}
    </a>
  );
}

export function LinkButtons({ links, copy = true }: { links: LinkView[]; copy?: boolean }) {
  if (!links.length) return null;
  return (
    <div className="links">
      {links.map((l) => (
        <span key={`${l.kind}-${l.id}`} className={`link lt-${l.type}`}>
          <ExternalLink link={l} className="link-open" />
          {copy && <CopyButton text={l.url} label="⧉" ariaLabel={`${l.label} 주소 복사`} className="link-copy" />}
        </span>
      ))}
    </div>
  );
}
