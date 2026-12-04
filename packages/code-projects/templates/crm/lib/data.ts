/**
 * The CRM's seed data: `lib/data/*.json`, checked once and exposed through typed accessors. There is no backend;
 * what the user changes (deal stages, notes, settings) lives in the browser through `lib/store.ts`.
 */
import activitiesJson from "./data/activities.json";
import contactsJson from "./data/contacts.json";
import dealsJson from "./data/deals.json";
import teamJson from "./data/team.json";

/** Pipeline stages, in board order. */
export const STAGES = [
  { id: "lead", label: "Lead", probability: 0.1 },
  { id: "qualified", label: "Qualified", probability: 0.25 },
  { id: "proposal", label: "Proposal", probability: 0.5 },
  { id: "negotiation", label: "Negotiation", probability: 0.75 },
  { id: "won", label: "Won", probability: 1 },
] as const;
export const ACTIVITY_TYPES = ["call", "email", "meeting", "note", "stage"] as const;
export const CONTACT_TAGS = ["Decision maker", "Champion", "Influencer", "Technical buyer"] as const;

export type StageId = (typeof STAGES)[number]["id"];
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export type ContactTag = (typeof CONTACT_TAGS)[number];

export interface TeamMember {
  id: string;
  name: string;
}

export interface Contact {
  id: string;
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  tag: ContactTag;
  ownerId: string;
  /** ISO date. */
  lastContactedAt: string;
}

export interface Deal {
  id: string;
  title: string;
  contactId: string;
  company: string;
  /** USD. */
  value: number;
  stage: StageId;
  ownerId: string;
  closeDate: string;
  createdAt: string;
}

export interface Activity {
  id: string;
  dealId: string;
  type: ActivityType;
  text: string;
  authorId: string;
  /** ISO timestamp. */
  at: string;
}

function oneOf<T extends string>(values: readonly T[], value: string, what: string): T {
  const found = values.find((v) => v === value);
  if (!found) throw new Error(`Unknown ${what} "${value}" in lib/data: expected one of ${values.join(", ")}.`);
  return found;
}

const STAGE_IDS = STAGES.map((s) => s.id);

const team: TeamMember[] = teamJson;
const contacts: Contact[] = contactsJson.map((c) => ({ ...c, tag: oneOf(CONTACT_TAGS, c.tag, "contact tag") }));
const deals: Deal[] = dealsJson.map((d) => ({ ...d, stage: oneOf(STAGE_IDS, d.stage, "stage") }));
const activities: Activity[] = activitiesJson.map((a) => ({ ...a, type: oneOf(ACTIVITY_TYPES, a.type, "activity type") }));

export const getTeam = (): TeamMember[] => team;
export const getMember = (id: string): TeamMember | undefined => team.find((m) => m.id === id);
export const getContacts = (): Contact[] => contacts;
export const getContact = (id: string): Contact | undefined => contacts.find((c) => c.id === id);
export const getDeals = (): Deal[] => deals;
export const getDeal = (id: string): Deal | undefined => deals.find((d) => d.id === id);
export const getDealsOf = (contactId: string): Deal[] => deals.filter((d) => d.contactId === contactId);
export const getActivities = (dealId: string): Activity[] => activities.filter((a) => a.dealId === dealId);
export const getStage = (id: StageId) => STAGES.find((s) => s.id === id) ?? STAGES[0];
export const isStageId = (value: string): value is StageId => STAGE_IDS.some((id) => id === value);
