"use client";

import { useState, type SyntheticEvent } from "react";

interface Row {
  label: string;
  firstUnlock: string | null;
  lastSeen: string | null;
  unlocks: number;
  handoffs: number;
  desks: number;
  requests: number;
  wallets: number;
  approvals: number;
  captures: number;
  releases: number;
}

const COLUMNS = [
  ["unlocks", "Unlocks"],
  ["handoffs", "Phone hand-offs"],
  ["desks", "Desks"],
  ["requests", "Requests"],
  ["wallets", "Guest wallets"],
  ["approvals", "Approved"],
  ["captures", "Captures"],
  ["releases", "Releases"],
] as const;

const day = (iso: string | null) => (iso === null ? "never" : iso.slice(0, 16).replace("T", " "));

export function UsageReader() {
  const [secret, setSecret] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function read(e: SyntheticEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/beta/usage", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as {
        labels?: Row[];
        error?: string;
      } | null;
      if (!res.ok || !Array.isArray(body?.labels)) {
        setRows(null);
        setError(body?.error ?? "Not available.");
        return;
      }
      setRows(body.labels);
    } catch {
      setError("The request failed.");
    }
  }

  return (
    <>
      <form className="usage-form" onSubmit={(e) => void read(e)}>
        <label htmlFor="usage-secret">Admin secret</label>
        <input
          id="usage-secret"
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
        <button type="submit">Read</button>
      </form>
      {error !== null && (
        <p className="usage-error" role="alert">
          {error}
        </p>
      )}
      {rows !== null && (
        <table className="usage-table" data-testid="usage-table">
          <thead>
            <tr>
              <th scope="col">Label</th>
              <th scope="col">First unlock</th>
              <th scope="col">Last seen</th>
              {COLUMNS.map(([key, name]) => (
                <th scope="col" key={key}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td>{day(r.firstUnlock)}</td>
                <td>{day(r.lastSeen)}</td>
                {COLUMNS.map(([key]) => (
                  <td key={key}>{r[key]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
