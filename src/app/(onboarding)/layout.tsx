import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCharacter } from "@/features/characters/application/character-service";
import { getSession } from "@/infrastructure/auth/session";

export const instant = false;

export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (await getCharacter()) redirect("/dashboard");
  return children;
}
