import { z } from "zod";

/** A note from a signed-in person, sent from the footer. The page and the sender are captured automatically. */
export interface Feedback {
  id: string;
  message: string;
  /** Path of the page they were on, such as /timeline. */
  page: string;
  byId: string;
  byName: string;
  resolved: boolean;
  createdAt: number;
}

export const feedbackInput = z.object({
  message: z.string().trim().min(1, "Write a few words first").max(2000),
  page: z.string().trim().max(300),
});
