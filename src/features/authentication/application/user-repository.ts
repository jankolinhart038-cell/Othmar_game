import { prisma } from "@/infrastructure/database/client";

export async function findUserForSession(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true },
  });
}
