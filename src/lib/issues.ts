import { z } from "zod";

export const ISSUE_CATEGORIES = ["mechanical", "electrical", "software", "print"] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = { mechanical: "Mechanical", software: "Software", electrical: "Electrical", print: "3D print break" };

export interface IssueMedia {
  url: string;
  title: string;
}

/** A robot problem someone logged ("intake jammed in match 12"). One line of text is enough; the rest is optional. */
export interface Issue {
  id: string;
  text: string;
  robotId: string | null;
  /** What kind of problem it is. Several can apply; empty when nobody said. */
  categories: IssueCategory[];
  /** Logged at a competition. Only then is a match number asked for. */
  competition: boolean;
  /** Free text such as "Q12". Empty unless it happened at a competition. */
  match: string;
  /** Optional details or notes beyond the one-line title. */
  description: string;
  fixed: boolean;
  /** What fixed it, written when the issue is closed. */
  fix: string;
  /** Photos and videos: Drive files or pasted links. */
  media: IssueMedia[];
  /** Set once the issue has been turned into a task. */
  taskId: string | null;
  createdBy: string;
  createdAt: number;
}

const id = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/, "Invalid id");

export const issueInput = z.object({
  text: z.string().trim().min(1, "Describe the issue").max(500),
  robotId: id.nullable().default(null),
  categories: z.array(z.enum(ISSUE_CATEGORIES)).max(4).default([]),
  competition: z.boolean().default(false),
  match: z.string().trim().max(30).default(""),
  description: z.string().trim().max(2000).default(""),
});
export const issueCategoryInput = z.object({ categories: z.array(z.enum(ISSUE_CATEGORIES)).max(4) });
export const issueNoteInput = z.object({ description: z.string().trim().max(2000) });
export const issueConvertInput = z.object({ issueId: id, subteamId: id });
export const issueFixInput = z.object({ fixed: z.boolean(), fix: z.string().trim().max(1000).default("") });
export const issueMediaInput = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    .url("Paste a full link, starting with https://")
    .refine((u) => /^https?:\/\//i.test(u), "Only http and https links can be attached"),
  title: z.string().trim().max(200).default(""),
});
