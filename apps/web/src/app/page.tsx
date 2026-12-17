import Link from "next/link";
import { River } from "@/components/river";

export default function Home() {
  return (
    <div className="home">
      <River />
      <p className="eyebrow">Authorize now, capture later, in USDC.</p>
      <h1>Card-style holds for stablecoin payments.</h1>
      <p className="lede">
        A hotel asks for a deposit. The guest approves a hold with a passkey. The funds stay in the
        guest&apos;s account, reserved for the hotel until checkout. The hotel captures what was
        spent, the rest is released, and nothing can be taken after the hold expires.
      </p>
      <div className="persona-grid">
        <Link href="/merchant" className="persona">
          <span className="persona-kicker">Front desk</span>
          <span className="persona-title">Merchant console</span>
          <span className="persona-body">
            Request a hold, share a link or QR, capture or release at checkout.
          </span>
        </Link>
        <Link href="/wallet" className="persona">
          <span className="persona-kicker">Guest</span>
          <span className="persona-title">Guest wallet</span>
          <span className="persona-body">
            Passkey wallet. Approve or decline holds, see available and held funds.
          </span>
        </Link>
      </div>
    </div>
  );
}
