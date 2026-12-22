import type { T } from "@/lib/i18n/translate.ts";
import { shorten } from "@/lib/testnet-proof";

function ExplorerIcon() {
  return (
    <svg className="tx-link-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** A contract or account on stellar.expert: the short id and an explorer icon. */
export function ExplorerLink({
  t,
  href,
  id,
  name,
}: {
  t: T;
  href: string;
  id: string;
  name: string;
}) {
  return (
    <a
      className="tx-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("{name} {id} on stellar.expert, opens in a new tab", { name, id })}
    >
      <code>{shorten(id)}</code>
      <ExplorerIcon />
    </a>
  );
}
