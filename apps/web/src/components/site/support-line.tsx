import { Fragment } from "react";

import { SLOGAN_SUPPORT } from "@/lib/slogan";

/**
 * The line under the slogan, sentence by sentence: each sentence stays whole, so a narrow
 * screen breaks it only after "once.", never mid-phrase. The text reads the same.
 */
export function SupportLine({ text = SLOGAN_SUPPORT }: { text?: string }) {
  const parts = text.split(/(?<=\.)\s+/);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={p}>
          {i > 0 ? " " : null}
          <span className="keep-phrase">{p}</span>
        </Fragment>
      ))}
    </>
  );
}
