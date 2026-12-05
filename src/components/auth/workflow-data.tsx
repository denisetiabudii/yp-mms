"use client";

import * as React from "react";

import { DataSourceProvider, type DataSourceValue } from "@/components/auth/data-source";
import { ActionsOverrideProvider, usePrototypeViewer, ViewerProvider } from "@/components/auth/viewer-provider";

/** Menyalurkan data database ke layar bersama, dengan cara yang sama seperti kerangka Mode Demo. */
export function WorkflowDataProvider({ value, selfLabel, children }: { value: DataSourceValue; selfLabel: string; children: React.ReactNode }) {
  const viewer = usePrototypeViewer();
  const content = (
    <DataSourceProvider value={value}>
      <ActionsOverrideProvider actions={value.actions}>{children}</ActionsOverrideProvider>
    </DataSourceProvider>
  );

  return viewer ? <ViewerProvider viewer={{ ...viewer, name: selfLabel }}>{content}</ViewerProvider> : content;
}
