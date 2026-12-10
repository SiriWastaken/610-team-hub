"use server";

// Thin server actions: each authenticates via runAction, then delegates to a service that validates
// input and checks the caller's role. Business rules live in src/server/services, not here.

import { cookies } from "next/headers";
import { runAction } from "@/server/action";
import { buildSubteamSummary, discordTarget, sendSubteamSummary } from "@/server/services/discord";
import { createAgendaItem, deleteAgendaItem, setAgendaStatus, updateAgendaItem } from "@/server/services/agenda";
import { deleteFeedback, sendFeedback, setFeedbackResolved } from "@/server/services/feedback";
import { createEvent, deleteEvent, updateEvent } from "@/server/services/events";
import { updateJournalBody } from "@/server/services/journal-doc";
import { createJournalEntry, deleteJournalEntry, moveJournalEntries, updateJournalEntry } from "@/server/services/journal";
import { markAllMentionsRead, markMentionsRead } from "@/server/services/notifications";
import { createProject, deleteProject, setProjectArchived, updateProject } from "@/server/services/projects";
import { createResource, renameResource, setResourceArchived } from "@/server/services/resources";
import { createLinkCode, unlinkDiscord } from "@/server/services/discord-link";
import { saveDiscordSettings, savePhases } from "@/server/services/settings";
import { createSubteam, deleteSubteam, updateSubteam } from "@/server/services/subteams";
import {
  addAttachment,
  addComment,
  arrangeTasks,
  createTask,
  deleteComment,
  editComment,
  deleteTask,
  joinTask,
  listComments,
  removeAttachment,
  updateChecklist,
  setTaskStatus,
  updateTask,
} from "@/server/services/tasks";
import { changeRole, createInvitation, deleteUser, renameUser, revokeInvitation, setUserDisabled } from "@/server/services/users";
import { assertCan } from "@/lib/permissions";
import { col } from "@/server/collections";
import { NotFoundError } from "@/server/services/common";

export const createTaskAction = async (input: unknown) => runAction((a) => createTask(a, input).then((t) => t.id));
export const updateTaskAction = async (id: string, input: unknown) => runAction((a) => updateTask(a, id, input).then(() => null));
export const setTaskStatusAction = async (taskId: string, status: string, order?: number) =>
  runAction((a) => setTaskStatus(a, { taskId, status, order }));
export const arrangeTasksAction = async (ids: string[]) => runAction((a) => arrangeTasks(a, ids));
export const joinTaskAction = async (id: string) => runAction((a) => joinTask(a, id));
export const deleteTaskAction = async (id: string) => runAction((a) => deleteTask(a, id));
/** Saves only the fields passed, for edit-in-place on the card. */
export const listCommentsAction = async (taskId: string) => runAction((a) => listComments(a, taskId), { refresh: false });
export const addCommentAction = async (taskId: string, body: string) => runAction((a) => addComment(a, taskId, { body }));
export const editCommentAction = async (taskId: string, commentId: string, body: string) => runAction((a) => editComment(a, taskId, commentId, { body }));
export const deleteCommentAction = async (taskId: string, commentId: string) => runAction((a) => deleteComment(a, taskId, commentId));
export const addAttachmentAction = async (taskId: string, input: unknown) => runAction((a) => addAttachment(a, taskId, input));
export const updateChecklistAction = async (taskId: string, op: unknown) => runAction((a) => updateChecklist(a, taskId, op));
export const removeAttachmentAction = async (taskId: string, id: string) => runAction((a) => removeAttachment(a, taskId, id));

export const createProjectAction = async (input: unknown) => runAction((a) => createProject(a, input).then((p) => p.id));
export const updateProjectAction = async (id: string, input: unknown) => runAction((a) => updateProject(a, id, input));
export const archiveProjectAction = async (id: string, archived: boolean) => runAction((a) => setProjectArchived(a, id, archived));
export const deleteProjectAction = async (id: string) => runAction((a) => deleteProject(a, id));

export const createEventAction = async (input: unknown) => runAction((a) => createEvent(a, input).then((e) => e.id));
export const updateEventAction = async (id: string, input: unknown) => runAction((a) => updateEvent(a, id, input));
export const deleteEventAction = async (id: string) => runAction((a) => deleteEvent(a, id));

export const createAgendaItemAction = async (input: unknown) => runAction((a) => createAgendaItem(a, input));
/** Saves only the fields passed; pass `rev` from a form so a stale edit is refused rather than overwriting. */
export const updateAgendaItemAction = async (id: string, input: unknown) => runAction((a) => updateAgendaItem(a, id, input));
export const deleteAgendaItemAction = async (id: string) => runAction((a) => deleteAgendaItem(a, id));
export const setAgendaStatusAction = async (date: string, status: string) => runAction((a) => setAgendaStatus(a, { date, status }));

export const createResourceAction = async (input: unknown) => runAction((a) => createResource(a, input).then((r) => r.id));
export const renameResourceAction = async (id: string, name: string) => runAction((a) => renameResource(a, id, name));
export const setResourceArchivedAction = async (id: string, archived: boolean) => runAction((a) => setResourceArchived(a, id, archived));

export const createJournalAction = async (input: unknown) => runAction((a) => createJournalEntry(a, input).then((j) => j.id));
// Autosave runs every few seconds while typing; the editor refreshes the entry list itself when needed.
export const updateJournalAction = async (id: string, input: unknown) =>
  runAction((a) => updateJournalEntry(a, id, input), { refresh: false });
export const updateJournalBodyAction = async (id: string, body: string) =>
  runAction((a) => updateJournalBody(a, id, body), { refresh: false });
export const moveJournalAction = async (ids: string[], folder: string) => runAction((a) => moveJournalEntries(a, { ids, folder }));
export const saveDiscordSettingsAction = async (input: unknown) => runAction((a) => saveDiscordSettings(a, input));
export const createDiscordLinkCodeAction = async () => runAction((a) => createLinkCode(a), { refresh: false });
export const unlinkDiscordAction = async () => runAction((a) => unlinkDiscord(a.uid));
export const savePhasesAction = async (input: unknown) => runAction((a) => savePhases(a, input));
export const deleteJournalAction = async (id: string) => runAction((a) => deleteJournalEntry(a, id));
export const markMentionsReadAction = async (entryId: string) => runAction((a) => markMentionsRead(a, entryId));
export const markTaskMentionsReadAction = async (taskId: string) => runAction((a) => markMentionsRead(a, taskId, "taskId"));
export const markAllMentionsReadAction = async () => runAction((a) => markAllMentionsRead(a));

export const createSubteamAction = async (input: unknown) => runAction((a) => createSubteam(a, input).then((s) => s.id));
export const updateSubteamAction = async (id: string, input: unknown) => runAction((a) => updateSubteam(a, id, input));
export const deleteSubteamAction = async (id: string, confirmName: string) => runAction((a) => deleteSubteam(a, id, confirmName));

export const deleteUserAction = async (uid: string, confirmName: string) => runAction((a) => deleteUser(a, uid, confirmName));
export const renameUserAction = async (uid: string, displayName: string) => runAction((a) => renameUser(a, { uid, displayName }));
export const changeRoleAction = async (uid: string, role: string) => runAction((a) => changeRole(a, { uid, role }));
export const setUserDisabledAction = async (uid: string, disabled: boolean) => runAction((a) => setUserDisabled(a, uid, disabled));
export const sendFeedbackAction = async (input: unknown) => runAction((a) => sendFeedback(a, input).then(() => null), { refresh: false });
export const resolveFeedbackAction = async (id: string, resolved: boolean) => runAction((a) => setFeedbackResolved(a, id, resolved));
export const deleteFeedbackAction = async (id: string) => runAction((a) => deleteFeedback(a, id));
export const inviteAction = async (input: unknown) => runAction((a) => createInvitation(a, input).then(() => null));
export const revokeInviteAction = async (email: string) => runAction((a) => revokeInvitation(a, email));

/** Summary text plus which delivery path is configured. Never exposes tokens or webhook URLs. */
export const discordPreviewAction = async (subteamId: string) =>
  runAction(async (a) => {
    assertCan(a.role, "discord:send");
    const sub = await col("subteams").doc(subteamId).get();
    if (!sub.exists) throw new NotFoundError("Subteam");
    const target = discordTarget(sub.get("discordChannelId") ?? null);
    return { text: await buildSubteamSummary(subteamId), target: target.kind };
  }, { refresh: false });
export const discordSendAction = async (subteamId: string) => runAction((a) => sendSubteamSummary(a, subteamId));

export async function setThemeAction(theme: string) {
  if (!["light", "dark", "system"].includes(theme)) return;
  (await cookies()).set("theme", theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

export async function setTaskViewAction(view: string) {
  if (view !== "board" && view !== "list") return;
  (await cookies()).set("task-view", view, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}
