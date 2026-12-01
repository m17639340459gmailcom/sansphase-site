"use client";

import { Copy } from "lucide-react";
import { useState } from "react";

export function BookVipUid({ uid, label, copy, copied, failed }: {
  uid: string;
  label: string;
  copy: string;
  copied: string;
  failed: string;
}) {
  const [status, setStatus] = useState("");

  async function copyUid() {
    try {
      await navigator.clipboard.writeText(uid);
      setStatus(copied);
    } catch {
      setStatus(failed);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
      <span>{label} <code className="select-all text-fg">{uid}</code></span>
      <button type="button" data-vip-copy-uid onClick={copyUid}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-1.5 font-medium text-accent hover:underline">
        <Copy aria-hidden className="size-3.5" /> {copy}
      </button>
      <span role="status">{status}</span>
    </div>
  );
}
