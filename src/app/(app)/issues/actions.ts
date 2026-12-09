"use server";

import { runAction } from "@/server/action";
import { convertIssueToTask, deleteIssue, logIssue, setIssueFixed } from "@/server/services/issues";

export const logIssueAction = async (input: unknown) => runAction((a) => logIssue(a, input));
export const setIssueFixedAction = async (id: string, fixed: boolean) => runAction((a) => setIssueFixed(a, id, fixed));
export const deleteIssueAction = async (id: string) => runAction((a) => deleteIssue(a, id));
export const convertIssueAction = async (issueId: string, subteamId: string) =>
  runAction((a) => convertIssueToTask(a, { issueId, subteamId }));
