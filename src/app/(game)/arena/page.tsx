import { Placeholder } from "@/components/placeholders/placeholder";
import { redirect } from "next/navigation";
import { getCharacter } from "@/features/characters/application/character-service";
import { getLocationAccess } from "@/features/world/application/location-access";
import { prisma } from "@/infrastructure/database/client";

export default async function ArenaPage() {
  const character = await getCharacter();
  if (!character) redirect("/intro");
  const access = await getLocationAccess(prisma, character.id, character.level, "pit-of-oaths");
  if (!access.unlocked) {
    return (
      <>
        <p className="eyebrow">Pit of Oaths</p>
        <h1>Arena Locked</h1>
        <div className="panel arena-placeholder">
          <h2>Complete Prísaha bez kráľa</h2>
          <p>Rhal, Strážca prísahy, reveals the historical origin of the Pit of Oaths. Complete the standalone discovery quest to unlock arena access.</p>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="eyebrow">Pit of Oaths</p>
      <h1>Arena</h1>
      <div className="panel arena-placeholder">
        <Placeholder label="Opponent selection" />
        <h2>PvP opponent selection is not implemented yet</h2>
        <p>The Pit of Oaths navigation is ready, but the existing PvP arena and opponent-selection interface is unavailable in this milestone.</p>
      </div>
    </>
  );
}
