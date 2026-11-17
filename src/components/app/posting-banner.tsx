// Explains, on every accounting page, whether money can be posted and why not.
import { Lock, ShieldCheck } from "lucide-react";
import { BLOCKING_QUESTIONS } from "@/domain/finance-policy";

export function PostingBanner({ enabled, compact = false }: { enabled: boolean; compact?: boolean }) {
  if (enabled) {
    return (
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-success/30 bg-success-soft px-4 py-2.5 text-[13px] text-success-fg">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>Posting is enabled. Approvals, payments and settlements post to the ledger.</span>
      </div>
    );
  }
  return (
    <div className="mb-4 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning-fg">
      <div className="flex items-start gap-2">
        <Lock className="mt-0.5 size-4 shrink-0" />
        <div>
          <b>Posting money is switched off.</b> Drafts, settlement preparation and adjustment requests work, and show indicative figures based on the
          proposed rules. Approving or paying advances, confirming settlements and approving adjustments stay disabled until the business confirms the
          financial policies.
          {!compact && (
            <ul className="mt-2 list-disc space-y-0.5 ps-5 text-[12.5px]">
              {BLOCKING_QUESTIONS.map((q) => (
                <li key={q.n}>#{q.n} — {q.topic}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
