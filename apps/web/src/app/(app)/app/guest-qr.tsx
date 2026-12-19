"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/**
 * The guest wallet on a phone: a QR of this site's own `/wallet`, drawn here from the address
 * the tester is on (no credentials in it). With the beta gate on, the phone asks for the code
 * once; a request link from the desk carries its own guest pass and opens without one.
 */
export function GuestQr() {
  const [drawn, setDrawn] = useState<{ url: string; qr: string | null } | null>(null);
  const qr = drawn ? (drawn.qr ?? "failed") : null;
  const target = drawn?.url ?? null;

  useEffect(() => {
    const url = `${window.location.origin}/wallet`;
    QRCode.toDataURL(url, {
      margin: 4,
      width: 320,
      errorCorrectionLevel: "M",
      color: { dark: "#0b1621", light: "#ffffff" },
    }).then(
      (dataUrl) => setDrawn({ url, qr: dataUrl }),
      () => setDrawn({ url, qr: null }),
    );
  }, []);

  return (
    <figure className="home-qr" data-testid="guest-qr">
      <div className="home-qr-box">
        {qr && qr !== "failed" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} width={120} height={120} alt="" />
        ) : null}
      </div>
      <figcaption>
        <strong>Guest wallet on your phone</strong>
        <span>
          Scan to open the wallet on your phone. It asks for the beta code once; a request link from
          the desk opens without one.
        </span>
        {qr === "failed" ? <span>Could not draw the QR code. Use the link instead.</span> : null}
        {target ? <a href="/wallet">{target.replace(/^https?:\/\//, "")}</a> : null}
      </figcaption>
    </figure>
  );
}
