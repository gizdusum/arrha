import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/mark";
import { MotionToggle } from "@/components/motion-toggle";
import { display, displayExt } from "@/fonts/display";
import { Door } from "./door";
import "./door.css";

export const metadata: Metadata = { title: "Arrha: enter the beta", robots: { index: false } };

/**
 * The door (design v4, "Two worlds"): between the public site and the beta app. src/proxy.ts
 * sends anyone who opens the app without access here, with `?next=` naming where they were
 * going; without one the code opens the beta home. Its own frame: neither the site's bar and
 * footer nor the app's shell.
 */
export default function BetaPage() {
  return (
    <div className={`door-world ${display.variable} ${displayExt.variable}`}>
      <header className="door-mast">
        <Wordmark />
        <span className="door-mast-note">Testnet beta</span>
        <Link className="door-back" href="/">
          Back to the site
        </Link>
      </header>
      <main className="door-main" id="main" tabIndex={-1}>
        {/* useSearchParams (the `next` path) needs a boundary; the fallback has the same frame. */}
        <Suspense fallback={<div className="door" data-phase="loading" />}>
          <Door />
        </Suspense>
      </main>
      <footer className="door-foot">
        <p>Testnet prototype. Built on Stellar. Not audited.</p>
        {/* WCAG 2.2.2: the landing's shared control pauses Arri's greeting. */}
        <MotionToggle />
      </footer>
    </div>
  );
}
