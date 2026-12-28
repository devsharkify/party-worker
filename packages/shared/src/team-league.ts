import type { OrgUnitType } from "./enums";

export interface LeagueLeader {
  userId: string;
  name: string;
  photoUrl: string | null;
}

/** One team in the weekly race: a leader and everyone below. */
export interface LeagueTeam {
  unitId: string;
  unitName: string;
  unitType: OrgUnitType;
  leader: LeagueLeader | null;
  /** teams with equal points share a place */
  rank: number;
  memberCount: number;
  activeMembers: number;
  weeklyPoints: number;
  /** events of the last 30 days that people really came to */
  eventsHeld: number;
  /** points needed to draw level with the team above; 0 at the top */
  pointsBehind: number;
  /** the viewer is in this team */
  isMine: boolean;
}

export interface LeagueMember extends LeagueLeader {
  rank: number;
  weeklyPoints: number;
  isLeader: boolean;
}

export interface TeamLeague {
  /** the area whose teams are compared */
  area: Omit<LeagueTeam, "rank" | "pointsBehind" | "isMine">;
  /** areas above that the viewer may open, highest first */
  path: { unitId: string; unitName: string }[];
  teams: LeagueTeam[];
  /** people working directly in this area, best first */
  members: LeagueMember[];
}

/** Places for a list already sorted by points, highest first. Equal points share a place. */
export function rankByPoints<T extends { weeklyPoints: number }>(sorted: T[]): (T & { rank: number; pointsBehind: number })[] {
  return sorted.map((item) => {
    const ahead = sorted.filter((other) => other.weeklyPoints > item.weeklyPoints);
    const next = ahead.at(-1);
    return { ...item, rank: ahead.length + 1, pointsBehind: next ? next.weeklyPoints - item.weeklyPoints : 0 };
  });
}
