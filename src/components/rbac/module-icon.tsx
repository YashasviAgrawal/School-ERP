import {
  Award,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  Inbox,
  Megaphone,
  NotebookPen,
  Settings,
  Shapes,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  Award,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  Inbox,
  Megaphone,
  NotebookPen,
  Settings,
  Users,
  Wallet,
};

/** Module icons are stored by name in the registry so they can cross the server/client boundary. */
export function ModuleIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Shapes;
  return <Icon className={className} />;
}
