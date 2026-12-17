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

// disabled: 미리보기처럼 진짜 주소를 열거나 복사하면 안 될 때. 링크 대신 눌리지 않는 버튼을 그린다.
export function LinkButtons({ links, copy = true, disabled = false }: { links: LinkView[]; copy?: boolean; disabled?: boolean }) {
  if (!links.length) return null;
  return (
    <div className="links">
      {links.map((l) => (
        <span key={`${l.kind}-${l.id}`} className={`link lt-${l.type}`}>
          {disabled ? (
            <button type="button" className="link-open" disabled>
              {l.label}
            </button>
          ) : (
            <ExternalLink link={l} className="link-open" />
          )}
          {copy && <CopyButton text={l.url} label="⧉" ariaLabel={`${l.label} 주소 복사`} className="link-copy" disabled={disabled} />}
        </span>
      ))}
    </div>
  );
}
