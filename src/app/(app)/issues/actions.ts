"use server";

import { runAction } from "@/server/action";
import { addIssueMedia, convertIssueToTask, deleteIssue, logIssue, removeIssueMedia, setIssueCategory, setIssueFixed, setIssueNote } from "@/server/services/issues";

export const logIssueAction = async (input: unknown) => runAction((a) => logIssue(a, input));
export const setIssueFixedAction = async (id: string, fixed: boolean, fix = "") => runAction((a) => setIssueFixed(a, id, { fixed, fix }));
export const setIssueCategoryAction = async (id: string, category: string | null) => runAction((a) => setIssueCategory(a, id, { category }));
export const setIssueNoteAction = async (id: string, description: string) => runAction((a) => setIssueNote(a, id, { description }));
export const addIssueMediaAction = async (id: string, input: unknown) => runAction((a) => addIssueMedia(a, id, input));
export const removeIssueMediaAction = async (id: string, input: unknown) => runAction((a) => removeIssueMedia(a, id, input));
export const deleteIssueAction = async (id: string) => runAction((a) => deleteIssue(a, id));
export const convertIssueAction = async (issueId: string, subteamId: string) =>
  runAction((a) => convertIssueToTask(a, { issueId, subteamId }));
