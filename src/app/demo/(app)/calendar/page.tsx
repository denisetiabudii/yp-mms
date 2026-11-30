"use client";

import { CalendarView } from "@/app/(dashboard)/calendar/calendar-view";
import { useDataSource } from "@/components/auth/data-source";

export default function DemoCalendarPage() {
  return <CalendarView meetings={useDataSource()?.meetings ?? []} />;
}
