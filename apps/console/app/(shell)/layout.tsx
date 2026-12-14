import { ConsoleShell } from "@/components/console-shell";

export default function ShellLayout({ children }: { children: React.ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>;
}
