"use client";
import * as React from "react";
import { Download } from "lucide-react";
import { Button, toast } from "@erp/ui";
import { errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";

/** "Excel" on a list: downloads it as it stands (its filters), every page, as a spreadsheet. */
export function ExcelButton({
  path,
  query,
  fileName,
  disabled,
}: {
  path: string;
  query?: Record<string, string | undefined>;
  fileName: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = React.useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const qs = new URLSearchParams(Object.entries(query ?? {}).filter((e): e is [string, string] => !!e[1]));
      await downloadFile(qs.size ? `${path}?${qs}` : path, fileName);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" onClick={download} loading={busy} disabled={disabled} title="Download this list as an Excel sheet">
      <Download /> Excel
    </Button>
  );
}
