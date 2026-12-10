import Link from "next/link";
import { Lock, PowerOff } from "lucide-react";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";

export function NoAccess({ what = "this page", back = "/admin" }: { what?: string; back?: string }) {
  return (
    <EmptyState
      icon={Lock}
      title="You don't have access"
      description={`Your role doesn't include ${what}. Ask your principal if you need it.`}
      action={
        <Button asChild variant="outline">
          <Link href={back}>Go back</Link>
        </Button>
      }
    />
  );
}

export function ModuleOff({ name }: { name: string }) {
  return (
    <EmptyState
      icon={PowerOff}
      title={`${name} is not switched on`}
      description="This module is not part of your school's plan yet. Contact VPS to enable it."
    />
  );
}
