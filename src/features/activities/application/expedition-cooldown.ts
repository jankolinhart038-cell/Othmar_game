export function expeditionCooldownSkipCost(remainingSeconds: number) {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return 0;
  return Math.max(1, Math.ceil(remainingSeconds / 300));
}
