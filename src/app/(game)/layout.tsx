import Link from "next/link";
import { redirect } from "next/navigation";
import { GameNavigation } from "@/components/game-navigation";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter } from "@/features/characters/application/character-service";

export const instant = false;

export default async function GameLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/login");
  const character = await getCharacter();
  if (!character) redirect("/intro");

  return (
    <div className="game-shell">
      <aside className="game-sidebar">
        <Link href="/dashboard" className="game-sidebar-brand">
          <span className="game-brand-mark" aria-hidden="true">O</span>
          <span className="game-brand-copy">
            <strong>Othmar</strong>
            <small>The Unremembered Kingdom</small>
          </span>
        </Link>
        <p className="game-sidebar-heading">The path</p>
        <GameNavigation />
      </aside>
      <div className="game-main-column">
        <header className="game-header">
          <div>
            <p className="game-header-caption">The Unremembered Kingdom</p>
          </div>
          <div className="character-strip" role="group" aria-label="Character summary">
            <div className="character-identity">
              <span className="character-name">{character.name}</span>
              <span className="character-race">{character.race}</span>
            </div>
            <div className="character-level">
              <div className="character-level-line">
                <span>Level {character.level}</span>
                {character.xpForNextLevel !== null ? (
                  <span>{character.xp} / {character.xpForNextLevel} XP</span>
                ) : (
                  <span className="character-max-level">MAX LEVEL</span>
                )}
              </div>
              {character.xpForNextLevel !== null && (
                <div
                  className="character-progress"
                  role="progressbar"
                  aria-label="Experience progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(character.xpProgressPercent)}
                >
                  <span style={{ width: `${character.xpProgressPercent}%` }} />
                </div>
              )}
            </div>
            <div className="game-stat">
              <span>Max HP</span>
              <strong>{character.derivedStats.maximumHp}</strong>
            </div>
            <div className="game-stat">
              <span>Gold</span>
              <strong>{character.goldMinor}</strong>
            </div>
            <div className="game-stat">
              <span>Ash seals</span>
              <strong>{character.ashSeals}</strong>
            </div>
          </div>
        </header>
        <main className="game-main">
          <div className="game-content">{children}</div>
        </main>
      </div>
    </div>
  );
}
