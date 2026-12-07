"use client";

import { useRef, useState } from "react";
import { RISE_POC_OPTIONS } from "@/lib/rise-pocs";
import {
  MAX_IMPORT_ROWS,
  TEMPLATE_HEADERS,
  parseCsv,
  rowsToResults,
  type RowResult,
} from "@/lib/unsubscribe-import";

interface Summary {
  added: number;
  alreadyOnList: number;
  duplicatesInFile: number;
  invalid: { index: number; error: string }[];
}

export default function BulkUpload({ secret, onDone }: { secret: string; onDone: () => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [results, setResults] = useState<RowResult[] | null>(null);
  const [ignoredColumns, setIgnoredColumns] = useState<string[]>([]);
  const [sheetNote, setSheetNote] = useState("");
  const [fileError, setFileError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setFileName("");
    setResults(null);
    setIgnoredColumns([]);
    setSheetNote("");
    setFileError("");
    setSummary(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function handleFile(file: File) {
    reset();
    setFileName(file.name);
    try {
      let grid: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file/browser");
        const sheets = await readXlsxFile(file);
        if (sheets.length === 0) {
          setFileError("The workbook has no sheets");
          return;
        }
        grid = sheets[0].data;
        if (sheets.length > 1) {
          setSheetNote(`Only the first sheet ("${sheets[0].sheet}") was read. Ignored: ${sheets.slice(1).map((x) => x.sheet).join(", ")}.`);
        }
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        grid = parseCsv(await file.text());
      } else {
        setFileError("Please upload a .csv or .xlsx file (for .xls, save it as .xlsx or .csv first)");
        return;
      }
      const parsed = rowsToResults(grid);
      if (parsed.fileError) setFileError(parsed.fileError);
      else {
        setResults(parsed.results!);
        setIgnoredColumns(parsed.ignoredColumns ?? []);
      }
    } catch {
      setFileError("Could not read that file. Make sure it is a valid .csv or .xlsx");
    }
  }

  const valid = results?.filter((r) => r.record) ?? [];
  const rejected = results?.filter((r) => r.error) ?? [];

  async function handleImport() {
    setSubmitting(true);
    setFileError("");
    try {
      const res = await fetch("/api/unsubscribes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret, records: valid.map((r) => r.record) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setSummary(data);
      setResults(null);
      onDone();
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setSubmitting(false);
    }
  }

  function downloadTemplate() {
    const sample = [TEMPLATE_HEADERS.join(","), `jane@example.com,Jane Doe,Example Co,India,${RISE_POC_OPTIONS[0]}`];
    const url = URL.createObjectURL(new Blob(["﻿" + sample.join("\r\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "no-send-list-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="px-4 py-2 border border-rise-green text-rise-green text-sm font-medium rounded-lg hover:bg-rise-green hover:text-white transition-colors"
      >
        Upload CSV / Excel
      </button>
    );
  }

  return (
    <div className="mb-6 bg-white rounded-xl shadow-sm overflow-hidden max-w-4xl mx-auto w-full text-left">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
        <h2 className="text-lg font-bold text-rise-black font-heading">Bulk Upload</h2>
        <button
          onClick={() => {
            setIsOpen(false);
            reset();
          }}
          className="text-sm text-rise-brown hover:text-rise-black"
        >
          Close
        </button>
      </div>

      <div className="px-6 py-4 space-y-4">
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">Primary POC is required on every row.</p>
          <p className="mt-1">
            Add the RISE person in the <strong>Primary POC</strong> column ({RISE_POC_OPTIONS.join(", ")}).
            Rows without a valid Primary POC are rejected.
          </p>
          <p className="mt-1">
            Columns: <strong>{TEMPLATE_HEADERS.join(", ")}</strong>. Email and Primary POC are required.
            Max {MAX_IMPORT_ROWS.toLocaleString()} rows.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            className="text-sm text-rise-brown file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-gray-200 file:bg-white file:text-sm file:text-rise-brown hover:file:border-rise-green"
          />
          <button type="button" onClick={downloadTemplate} className="text-sm text-rise-green hover:underline">
            Download template
          </button>
        </div>

        {fileError && (
          <p className="text-sm text-red-500">
            {fileName && `${fileName}: `}
            {fileError}
          </p>
        )}

        {results && (
          <div className="space-y-3">
            <p className="text-sm text-rise-black">
              <strong>{valid.length}</strong> ready to add
              {rejected.length > 0 && (
                <>
                  , <strong className="text-red-500">{rejected.length}</strong> rejected
                </>
              )}
              . Emails already on the list or repeated in the file are skipped automatically.
            </p>
            {sheetNote && (
              <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {sheetNote}
              </p>
            )}
            {ignoredColumns.length > 0 && (
              <p className="text-sm text-red-500">
                Column not recognised: <strong>{ignoredColumns.join(", ")}</strong>. Fix the header to
                match the template (or delete the column) and upload again. Nothing is added until then.
              </p>
            )}
            {rejected.length > 0 && (
              <p className="text-sm text-red-500">
                Fix the rows below in your file and upload it again. Nothing is added until every row has
                its required fields.
              </p>
            )}

            {rejected.length > 0 && (
              <div className="max-h-48 overflow-y-auto border border-red-100 rounded-lg">
                <table className="w-full text-xs">
                  <tbody>
                    {rejected.map((r) => (
                      <tr key={r.row} className="border-b border-red-50 last:border-0">
                        <td className="px-3 py-1.5 text-rise-brown whitespace-nowrap">Row {r.row}</td>
                        <td className="px-3 py-1.5 text-red-500">{r.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end">
              <button
                onClick={handleImport}
                disabled={submitting || valid.length === 0 || rejected.length > 0 || ignoredColumns.length > 0}
                className="px-4 py-2 bg-rise-green text-white text-sm font-medium rounded-lg hover:bg-rise-green/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? "Adding..." : `Add ${valid.length} to List`}
              </button>
            </div>
          </div>
        )}

        {summary && (
          <div className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-900">
            Added <strong>{summary.added}</strong>
            {summary.alreadyOnList > 0 && <>, {summary.alreadyOnList} already on the list</>}
            {summary.duplicatesInFile > 0 && <>, {summary.duplicatesInFile} repeated in the file</>}
            {summary.invalid.length > 0 && <>, {summary.invalid.length} invalid</>}.
          </div>
        )}
      </div>
    </div>
  );
}
