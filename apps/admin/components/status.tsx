"use client";
import { SystemStatusCard } from "@erp/ui/shell";
import { api } from "@/lib/api";

export function Status({ className }: { className?: string }) {
  return <SystemStatusCard load={(signal) => api.health(signal)} className={className} />;
}
