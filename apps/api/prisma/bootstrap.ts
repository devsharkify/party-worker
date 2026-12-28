import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { phoneSchema } from "@pw/shared";

/**
 * First-time setup of an EMPTY live database: the state, its districts and the
 * first HQ admin. Everything else is added from the admin console.
 *
 *   tsx prisma/bootstrap.ts <phone> "<name>"
 */
const DISTRICTS = [
  "Adilabad", "Bhadradri Kothagudem", "Hanumakonda", "Hyderabad", "Jagtial", "Jangaon",
  "Jayashankar Bhupalpally", "Jogulamba Gadwal", "Kamareddy", "Karimnagar", "Khammam",
  "Kumuram Bheem Asifabad", "Mahabubabad", "Mahabubnagar", "Mancherial", "Medak",
  "Medchal-Malkajgiri", "Mulugu", "Nagarkurnool", "Nalgonda", "Narayanpet", "Nirmal",
  "Nizamabad", "Peddapalli", "Rajanna Sircilla", "Rangareddy", "Sangareddy", "Siddipet",
  "Suryapet", "Vikarabad", "Wanaparthy", "Warangal", "Yadadri Bhuvanagiri",
];

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const [phoneArg, name] = process.argv.slice(2);
  const phone = phoneSchema.safeParse(phoneArg);
  if (!phone.success || !name?.trim()) {
    throw new Error('Usage: tsx prisma/bootstrap.ts <10-digit phone> "<name>"');
  }
  await prisma.$transaction(async (tx) => {
    if ((await tx.orgUnit.count()) > 0 || (await tx.user.count()) > 0) {
      throw new Error("The database already has data; nothing was changed.");
    }
    const state = await tx.orgUnit.create({ data: { name: "Telangana", type: "state" } });
    await tx.orgUnit.createMany({
      data: DISTRICTS.map((d) => ({ name: d, type: "district" as const, parentId: state.id })),
    });
    await tx.user.create({
      data: {
        phone: phone.data,
        name: name.trim(),
        role: "hq_admin",
        designation: "State HQ",
        orgUnitId: state.id,
        preferredLanguage: "en",
      },
    });
  });
  console.log(`Ready: Telangana, ${DISTRICTS.length} districts, 1 HQ admin.`);
}

main()
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
