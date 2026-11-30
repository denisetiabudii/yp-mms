"use client";

import { MeetingsView } from "@/app/(dashboard)/meetings/meetings-view";
import { useDataSource } from "@/components/auth/data-source";

export default function DemoMeetingsPage() {
  return <MeetingsView meetings={useDataSource()?.meetings ?? []} />;
}
