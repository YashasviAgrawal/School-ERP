"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { CloudOff, RefreshCw } from "lucide-react";
import { saveTeacherAttendanceAction } from "@/server/modules/attendance/actions";
import { useT } from "@/lib/i18n/client";
import { dequeue, isNetworkError, OUTBOX_EVENT, readOutbox, type QueuedRegister } from "./offline";

/**
 * Mounted once in the teacher app. Sends registers that were submitted without
 * network as soon as the phone is back online, and shows how many are waiting.
 */
export function AttendanceSync() {
  const router = useRouter();
  const pathname = usePathname();
  const t = useT();
  const [waiting, setWaiting] = React.useState<QueuedRegister[]>([]);
  const [sending, setSending] = React.useState(false);
  const busy = React.useRef(false);

  const flush = React.useCallback(async () => {
    if (busy.current) return;
    const items = readOutbox();
    setWaiting(items);
    if (!items.length || !navigator.onLine) return;
    busy.current = true;
    setSending(true);
    let sent = 0;
    try {
      for (const item of items) {
        let res: Awaited<ReturnType<typeof saveTeacherAttendanceAction>>;
        try {
          res = await saveTeacherAttendanceAction(item.input, item.key);
        } catch (e) {
          if (isNetworkError(e)) break; // still offline: try again on the next "online"
          throw e;
        }
        dequeue(item.key);
        if (res.ok) {
          sent++;
          toast.success(t.teacher.sync.sent(item.label), {
            description: res.data.alerted ? t.teacher.att.parentsTold(res.data.alerted) : undefined,
          });
        } else {
          // the server answered and refused (day locked, roster changed): retrying won't help
          toast.error(t.teacher.sync.notSaved(item.label), { description: res.error.message, duration: 12_000 });
        }
      }
    } finally {
      busy.current = false;
      setSending(false);
      setWaiting(readOutbox());
      if (sent) router.refresh();
    }
  }, [router, t]);

  React.useEffect(() => {
    // first pass after mount, outside the render that mounted us
    const first = window.setTimeout(flush, 0);
    const changed = () => setWaiting(readOutbox());
    window.addEventListener("online", flush);
    window.addEventListener(OUTBOX_EVENT, changed);
    window.addEventListener("storage", changed);
    const timer = window.setInterval(flush, 60_000);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener("online", flush);
      window.removeEventListener(OUTBOX_EVENT, changed);
      window.removeEventListener("storage", changed);
      window.clearInterval(timer);
    };
  }, [flush]);

  // the register screen shows its own "waiting" state
  if (!waiting.length || pathname.startsWith("/teacher/attendance/")) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-30 mx-auto flex max-w-[480px] justify-center px-4" style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}>
      <button
        type="button"
        onClick={flush}
        className="pointer-events-auto flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-[13px] font-medium text-background shadow-lifted transition active:scale-[0.97]"
      >
        {sending ? <RefreshCw className="size-4 animate-spin" /> : <CloudOff className="size-4" />}
        {waiting.length === 1 ? t.teacher.sync.waitingOne(waiting[0].label) : t.teacher.sync.waitingMany(waiting.length)}
        <span className="opacity-60">· {sending ? t.teacher.sync.sending : t.teacher.sync.retry}</span>
      </button>
    </div>
  );
}
