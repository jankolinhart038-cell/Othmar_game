import Link from "next/link";
import { redirect } from "next/navigation";
import { gameNavigation } from "@/components/navigation";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter } from "@/features/characters/application/character-service";

export const instant = false;

export default async function GameLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/login");
  const character = await getCharacter();

  return (
    <div className="game-shell">
      <header className="game-header">
        <Link className="brand" href="/dashboard">OTHMAR</Link>
        <div className="character-strip">
          <span className="stat">Character<strong>{character?.name ?? "Unbound"}</strong></span>
          <span className="stat">Level<strong>{character?.level ?? 1}</strong></span>
          <span className="stat">Health<strong>{character?.derivedStats.maximumHp ?? 180}</strong></span>
          <span className="stat">Gold<strong>{character?.goldMinor ?? 0}</strong></span>
        </div>
      </header>
      <nav className="game-nav" aria-label="Game navigation">
        {gameNavigation.map((item) => (
          <Link href={item.href} key={item.href}>{item.label}</Link>
        ))}
      </nav>
      <main className="game-main">{children}</main>
      <aside className="context-sidebar">
        <p className="eyebrow">Current context</p>
        <div className="panel">
          <h2>No active task</h2>
          <p>Your next adventure is yet to be recorded.</p>
        </div>
      </aside>
    </div>
  );
}
