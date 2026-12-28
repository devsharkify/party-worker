/** One voter as the question engine sees it. */
export interface QuestionVoter {
  id: string;
  name: string;
  nameTe: string | null;
  age: number | null;
  gender: string | null;
  house: string | null;
  partNo: number | null;
  boothName: string | null;
}

export type Gender = "M" | "F" | "O";
export type GroupBy = "gender" | "ageBand" | "booth";
export type Intent = "count" | "list" | "avgAge" | "oldest" | "youngest" | "help";

export interface Filters {
  gender?: Gender;
  ageMin?: number;
  ageMax?: number;
  /** Words that must all appear in the voter's name. */
  nameWords: string[];
  /** When set, the name must START with this (first or last name). */
  namePrefix?: string;
  partNo?: number;
  houseNo?: string;
  /** Booth-name words matched against the voter's booth. */
  areaWords: string[];
  /** An area the user named that matches no booth on this phone. */
  unknownArea?: string;
}

export interface ParsedQuestion {
  intent: Intent;
  filters: Filters;
  groupBy?: GroupBy;
  /** Short English trace of what was understood. */
  understood: string[];
}

export interface BreakdownRow {
  label: string;
  count: number;
  pct: number;
}

export interface Answer {
  text: string;
  matched: number;
  breakdown?: BreakdownRow[];
  sample?: QuestionVoter[];
}
