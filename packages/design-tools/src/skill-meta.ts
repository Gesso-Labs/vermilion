/** The categories of the skill library (`kits/web-motion`), in the order the index lists them. */
export const SKILL_CATEGORIES = ["scroll", "text", "interaction", "media", "3d", "transition", "art-direction"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];
