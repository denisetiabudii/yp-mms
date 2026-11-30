"use client";

import * as React from "react";

import { createFeedbackRunner, type Feedback } from "@/components/demo/action-feedback";
import { useDemoRun } from "@/components/demo/use-demo";
import { useToast } from "@/components/feedback/toast-provider";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";

/**
 * Jalankan perintah domain demo dengan umpan balik toast yang konsisten (satu toast sesuai hasil sebenarnya).
 * Memakai infrastruktur toast yang ada (ToastProvider) dan store demo yang sama.
 */
export function useDemoAction() {
  const run = useDemoRun();
  const toast = useToast();
  const runner = React.useMemo(() => createFeedbackRunner(toast), [toast]);

  return React.useCallback(
    <T,>(command: (db: DemoDb, actor: Actor) => CommandResult<T>, feedback: Feedback<T>) => runner.run(() => run(command), feedback),
    [runner, run],
  );
}
