"use client";

import { pageCount, pageWindow } from "@/lib/pagination";

const BTN =
  "min-w-9 px-3 py-1.5 rounded-lg border text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
const BTN_IDLE = `${BTN} border-gray-200 text-rise-brown bg-white`;

/**
 * "Showing 1–50 of 425" with First / Prev / page numbers / Next / Last.
 * Renders nothing when there are no rows, and no buttons for a single page.
 */
export default function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  if (total === 0) return null;
  const totalPages = pageCount(total, pageSize);
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 my-3 text-sm">
      <span className="text-rise-brown">
        Showing {from}–{to} of {total}
      </span>
      {totalPages > 1 && (
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onPageChange(1)} disabled={page <= 1} className={BTN_IDLE}>
            « First
          </button>
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            className={BTN_IDLE}
          >
            Prev
          </button>
          {pageWindow(page, totalPages).map((p, i) =>
            p === null ? (
              <span key={`gap-${i}`} className="px-1 text-rise-brown">
                …
              </span>
            ) : (
              <button
                type="button"
                key={p}
                onClick={() => onPageChange(p)}
                aria-current={p === page ? "page" : undefined}
                className={`${BTN} ${
                  p === page
                    ? "bg-rise-green text-white border-rise-green"
                    : "border-gray-200 text-rise-brown bg-white hover:border-rise-green"
                }`}
              >
                {p}
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
            className={BTN_IDLE}
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={page >= totalPages}
            className={BTN_IDLE}
          >
            Last »
          </button>
        </div>
      )}
    </div>
  );
}
