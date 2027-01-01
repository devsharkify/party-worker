import type { ContactCounts } from "@pw/shared";
import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";

export async function countContacts(prisma: PrismaService, where: Prisma.ElectionContactWhereInput): Promise<ContactCounts> {
  const count = (extra: Prisma.ElectionContactWhereInput = {}) => prisma.electionContact.count({ where: { AND: [where, extra] } });
  const [total, supporters, undecided, onRoll, voted] = await Promise.all([
    count(),
    count({ status: "supporter" }),
    count({ status: "undecided" }),
    count({ isOnRoll: true }),
    count({ hasVoted: true }),
  ]);
  return { total, supporters, undecided, onRoll, voted };
}
