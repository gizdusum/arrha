"use client";

import Link from "next/link";
import { MockBanner } from "@/components/ui";
import { config } from "@/lib/arrha/config";
import { useHoldBackend } from "@/lib/arrha/react";
import { FYSTACK_ON } from "@/lib/fystack/settlements";
import { useT } from "@/lib/i18n/client";
import { useMerchant } from "@/lib/merchant/use-merchant";
import styles from "../desk.module.css";
import { FystackSettlement } from "../fystack-settlement";

/**
 * The desk's "Settlement" tab: the Fystack settlement panel on its own page, out of the desk's
 * main column (beta UX phase 1), with the same behaviour it had there. The desk links here with
 * one "Settlement" link. It uses this tab's desk key, as the desk does, so it is the same desk.
 */
export function SettlementConsole() {
  const t = useT();
  const backend = useHoldBackend();
  const merchant = useMerchant();
  const isMock = backend?.isMock === true;
  const ready = merchant.kind === "mock" || merchant.ready === true;
  const address = merchant.address && ready ? merchant.address : null;

  return (
    <div className={styles.desk} data-testid="settlement-page">
      <header className={styles.head}>
        <div>
          <p className={styles.backLink}>
            <Link href="/merchant">← {t("Front desk")}</Link>
          </p>
          <h1>{t("Settlement")}</h1>
          <p className={styles.lede}>
            {t(
              "Move what the desk charged to the hotel’s Fystack wallet. Guest money is never touched here.",
            )}
          </p>
        </div>
      </header>

      {config.backend === "mock" && <MockBanner />}

      {!FYSTACK_ON ? (
        <p className={styles.empty} data-testid="settlement-off">
          {t("Settlement with Fystack is off in this build (docs/fystack.md).")}
        </p>
      ) : address ? (
        <div className={styles.settlementColumn}>
          <FystackSettlement merchant={merchant} isMock={isMock} />
        </div>
      ) : merchant.kind === "testnet" && merchant.ready === null && !merchant.error ? (
        <p className={styles.loading}>{t("Checking this desk…")}</p>
      ) : (
        <p className={styles.empty} data-testid="settlement-needs-desk">
          {t("Set up the front desk in this tab first, then come back here.")}{" "}
          <Link href="/merchant" className={styles.deskLink}>
            {t("Go to the front desk")}
          </Link>
        </p>
      )}
    </div>
  );
}
