"use client";

import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/lib/brand";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md px-5 py-20">
      <p className="text-sm font-medium">{APP_NAME} could not load this page.</p>
      <p className="mt-1 text-sm text-fg-2">Check your connection and try again. If it keeps happening, tell a mentor.</p>
      <Button size="sm" className="mt-4" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
