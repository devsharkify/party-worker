import { saveOrQueue } from "./outbox";
import { updateCache } from "./local-cache";
import type { Voter, VoterDetail } from "./voters";

type VoterEdit = Partial<
  Pick<Voter, "votingStatus" | "isVoted" | "mobile" | "notes" | "latitude" | "longitude">
>;

const change = <T extends Voter>(v: T, id: string, edit: VoterEdit): T => (v.id === id ? { ...v, ...edit } : v);

/** Save a voter edit, or keep it on the phone; the phone's own copies follow either way. */
export async function saveVoterEdit(voter: Voter, edit: VoterEdit): Promise<Voter> {
  const res = await saveOrQueue<Voter>("PATCH", `/voters/detail/${voter.id}`, edit);
  await updateCache<VoterDetail>(`/voters/detail/${voter.id}`, (d) => ({
    ...d,
    voter: change(d.voter, voter.id, edit),
  }));
  await updateCache<{ voters: Voter[] }>("/panna/mine", (d) => ({
    ...d,
    voters: d.voters.map((v) => change(v, voter.id, edit)),
  }));
  return res.queued ? { ...voter, ...edit } : res.data;
}
