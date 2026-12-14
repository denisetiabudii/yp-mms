import { redirect } from "next/navigation";

import { getSessionState } from "@/lib/auth/session";
import { helpAssistantConfigured } from "@/lib/help/ask";
import { guideFor } from "@/lib/help/guide";

import { HelpView } from "./help-view";

export const metadata = { title: "Bantuan | YP-MMS" };

export default async function HelpPage() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  return <HelpView sections={[...guideFor(session.user.role)]} assistant={helpAssistantConfigured()} />;
}
