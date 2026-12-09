import { z } from "zod";

export interface IssueMedia {
  url: string;
  title: string;
}

/** A robot problem someone logged ("intake jammed in match 12"). One line of text is enough; the rest is optional. */
export interface Issue {
  id: string;
  text: string;
  robotId: string | null;
  /** Free text such as "Q12" or "practice". */
  match: string;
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
  match: z.string().trim().max(30).default(""),
});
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
