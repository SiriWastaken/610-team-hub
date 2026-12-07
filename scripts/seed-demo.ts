// Fills the LOCAL emulator with fake but realistic Team 610 data, to see how the app looks with content.
//   npm run seed:demo          add demo data (replaces earlier demo data)
//   npm run seed:demo:wipe     remove only demo data
// Every demo document carries `demo: true`; the wipe deletes exactly those, so your own data is never touched.
// Refuses to run unless the Firestore emulator host is set, so it can never write to a real project.
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("seed-demo: FIRESTORE_EMULATOR_HOST is not set. Refusing to write demo data to a real project.");
  process.exit(1);
}
initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? "demo-teamhub" });
const db: Firestore = getFirestore();
const COLLECTIONS = ["tasks", "projects", "events", "journal", "users", "subteams", "resources", "agendas", "agendaItems"];

async function wipe() {
  let n = 0;
  for (const c of COLLECTIONS) {
    const snap = await db.collection(c).where("demo", "==", true).get();
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = db.batch();
      // Tasks go with their comments.
      if (c === "tasks") await Promise.all(snap.docs.slice(i, i + 400).map((d) => db.recursiveDelete(d.ref)));
      else snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    n += snap.size;
  }
  return n;
}

// Dates relative to today in the team's time zone, as YYYY-MM-DD.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
const day = (offset: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const ago = (days: number) => Timestamp.fromMillis(Date.now() - days * 86_400_000);

// Subteams: the ones you made keep their documents; any missing one is created as demo data.
const SUBTEAMS: [id: string, name: string, color: string, description: string][] = [
  ["design", "Design", "blue", "CAD, robot architecture and design reviews"],
  ["manufacturing", "Manufacturing", "orange", "Machining, fabrication and assembly"],
  ["electrical", "Electrical", "amber", "Wiring, power distribution and sensors"],
  ["programming", "Programming", "green", "Robot code, autonomous and vision"],
  ["strategy-scouting", "Strategy-Scouting", "violet", "Game analysis, scouting app and match strategy"],
  ["sponsorship-pr", "Sponsorship/PR", "rose", "Sponsors, grants, outreach and social media"],
  ["project-managment-communications", "Project Managment/Communications", "teal", "Schedules, meetings and team communication"],
];

const PEOPLE: [id: string, name: string, role: string][] = [
  ["maya", "Maya Chen", "executive"],
  ["arjun", "Arjun Patel", "executive"],
  ["liam", "Liam O'Connor", "member"],
  ["sofia", "Sofia Rossi", "member"],
  ["ethan", "Ethan Nguyen", "executive"],
  ["priya", "Priya Sharma", "member"],
  ["noah", "Noah Williams", "member"],
  ["zara", "Zara Ahmed", "executive"],
  ["owen", "Owen MacDonald", "member"],
  ["hannah", "Hannah Kim", "member"],
  ["daniel", "Daniel Okafor", "member"],
  ["grace", "Grace Thompson", "mentor"],
];

const PROJECTS: [id: string, name: string, subteam: string | null, description: string][] = [
  ["intake", "Ground intake prototype", "design", "Over-the-bumper roller intake, sized to be adapted after kickoff."],
  ["elevator", "Two-stage elevator", "manufacturing", "Offseason elevator for practising cascade rigging and tensioning."],
  ["harness", "Wiring harness standard", "electrical", "Labelled, documented harness layout reused on the 2027 robot."],
  ["auto", "Autonomous path library", "programming", "Reusable path following and auto selection for the new drivetrain."],
  ["scouting", "Scouting app 2027", "strategy-scouting", "Update the scouting app and dashboard for the new game."],
  ["sponsors", "2027 sponsorship drive", "sponsorship-pr", "Renew returning sponsors and pitch three new ones."],
  ["kickoff", "Kickoff readiness", null, "Everything that has to be ready before the season starts."],
];

type T = [key: string, title: string, subteam: string, status: string, priority: string, start: number | null, due: number | null, project: string | null, who: string | null, deps?: string[], description?: string];
const TASKS: T[] = [
  // Design
  ["d1", "Finalize intake roller spacing", "design", "completed", "high", -24, -14, "intake", "maya"],
  ["d2", "CAD intake side plates", "design", "in_progress", "high", -12, 3, "intake", "maya", ["d1"], "Two 1/4 in. aluminum plates with lightening pockets. Export DXFs for the router."],
  ["d3", "Design review: intake v1", "design", "not_started", "medium", 4, 5, "intake", "liam", ["d2"]],
  ["d4", "Update robot CAD template for 2027", "design", "not_started", "medium", 2, 18, "kickoff", "sofia"],
  ["d5", "Bumper mounting brackets", "design", "blocked", "low", -6, 8, null, "liam", [], "Waiting on final frame perimeter from the drivetrain CAD."],
  ["d6", "Document CAD naming conventions", "design", "not_started", "low", null, 25, "kickoff", null],
  // Manufacturing
  ["m1", "Cut elevator tubes to length", "manufacturing", "completed", "medium", -20, -15, "elevator", "ethan"],
  ["m2", "Machine elevator gussets on the router", "manufacturing", "in_progress", "high", -8, 1, "elevator", "noah", ["m1"]],
  ["m3", "Assemble and rig elevator stages", "manufacturing", "not_started", "high", 2, 10, "elevator", "ethan", ["m2"]],
  ["m4", "Router spindle maintenance", "manufacturing", "not_started", "urgent", null, -2, null, "owen", [], "Spindle is running hot. Replace bearings before the next long job."],
  ["m5", "Cut intake side plates", "manufacturing", "not_started", "medium", 6, 9, "intake", "noah", ["d2"]],
  ["m6", "Restock bolts, rivets and bearings", "manufacturing", "in_progress", "medium", -3, 4, "kickoff", "owen"],
  ["m7", "Shop safety refresher for new members", "manufacturing", "completed", "high", -30, -27, "kickoff", "ethan"],
  // Electrical
  ["e1", "Write wiring harness standard", "electrical", "in_progress", "medium", -10, 6, "harness", "zara"],
  ["e2", "Crimp and test CAN harness", "electrical", "not_started", "medium", 7, 14, "harness", "priya", ["e1"]],
  ["e3", "Replace damaged PDH breakers", "electrical", "completed", "urgent", -9, -7, null, "priya"],
  ["e4", "Mount limit switches on elevator", "electrical", "not_started", "medium", 11, 13, "elevator", "zara", ["m3"]],
  ["e5", "Battery load test and labelling", "electrical", "blocked", "high", -5, -1, "kickoff", "hannah", [], "Battery beak is broken. New one ordered."],
  ["e6", "Inventory spare motor controllers", "electrical", "not_started", "low", null, 20, "kickoff", null],
  // Programming
  ["p1", "Port drivetrain code to 2027 WPILib beta", "programming", "in_progress", "high", -7, 5, "kickoff", "arjun"],
  ["p2", "Path following with PathPlanner", "programming", "in_progress", "high", -14, 2, "auto", "daniel"],
  ["p3", "Auto chooser on the dashboard", "programming", "not_started", "medium", 3, 8, "auto", "daniel", ["p2"]],
  ["p4", "AprilTag pose estimation", "programming", "not_started", "high", 5, 21, "auto", "arjun"],
  ["p5", "Elevator position control", "programming", "not_started", "medium", 11, 16, "elevator", "hannah", ["m3", "e4"]],
  ["p6", "Fix intake current limit tripping", "programming", "completed", "urgent", -5, -4, "intake", "arjun"],
  ["p7", "Unit tests for swerve kinematics", "programming", "not_started", "low", null, 30, null, null],
  // Strategy-Scouting
  ["s1", "Kickoff game analysis worksheet", "strategy-scouting", "not_started", "high", 10, 33, "kickoff", "sofia"],
  ["s2", "Review last season's scouting data", "strategy-scouting", "completed", "medium", -18, -10, "scouting", "liam"],
  ["s3", "Update scouting app form fields", "strategy-scouting", "not_started", "medium", 33, 40, "scouting", "daniel", ["s1"]],
  ["s4", "Train new scouts with match videos", "strategy-scouting", "in_progress", "medium", -4, 12, "scouting", "sofia"],
  // Sponsorship/PR
  ["b1", "Send renewal letters to returning sponsors", "sponsorship-pr", "in_progress", "high", -10, 0, "sponsors", "grace"],
  ["b2", "Pitch deck for new sponsors", "sponsorship-pr", "completed", "medium", -21, -12, "sponsors", "zara"],
  ["b3", "Apply for community grant", "sponsorship-pr", "not_started", "urgent", 0, 7, "sponsors", "maya", [], "Application closes this week. Needs the budget from Project Management."],
  ["b4", "Post build season preview on Instagram", "sponsorship-pr", "not_started", "low", 12, 15, null, "hannah"],
  ["b5", "Robot demo at the library open house", "sponsorship-pr", "not_started", "medium", 16, 17, null, "owen"],
  // Project Management / Communications
  ["c1", "Draft 2027 build season schedule", "project-managment-communications", "in_progress", "high", -6, 4, "kickoff", "maya"],
  ["c2", "Season budget for the grant application", "project-managment-communications", "not_started", "urgent", -1, 3, "sponsors", "grace"],
  ["c3", "Kickoff day logistics and food", "project-managment-communications", "not_started", "medium", 20, 33, "kickoff", "zara", ["c1"]],
  ["c4", "Collect parent consent forms", "project-managment-communications", "blocked", "high", -15, -3, "kickoff", "noah", [], "Twelve forms still missing. Reminder sent to parents."],
];

const EVENTS: [title: string, type: string, start: number, end: number, time: string | null, location: string, subteam: string | null, description: string][] = [
  ["General meeting", "meeting", 2, 2, "18:30", "Room 214", null, "Kickoff plan and subteam updates."],
  ["Saturday build session", "build", 6, 6, "10:00", "Shop", null, ""],
  ["Elevator test day", "build", 13, 13, "15:30", "Shop", "manufacturing", "Bring the rigging kit and spare cable."],
  ["Library open house demo", "outreach", 17, 17, "13:00", "Public library", "sponsorship-pr", "Drive the offseason robot for visitors."],
  ["Sponsor check-in call", "meeting", 9, 9, "17:00", "Online", "sponsorship-pr", ""],
  ["Scout training night", "meeting", 11, 11, "18:30", "Room 214", "strategy-scouting", ""],
  ["Winter break, shop closed", "other", 18, 30, null, "", null, ""],
  ["FRC Kickoff", "competition", 33, 33, "11:00", "Cafeteria", null, "Game reveal stream, then strategy breakout by subteam."],
  ["Programming sprint", "build", 4, 5, "16:00", "Lab", "programming", "Auto paths and the dashboard chooser."],
];

const JOURNAL: [daysAgo: number, title: string, who: string, body: string][] = [
  [0, "Router and intake progress", "maya", "Router spindle ran hot again during the gusset job. Owen is ordering bearings and we are pausing long jobs until they arrive.\n\nIntake side plates are about 70% done in CAD. Design review moved to Thursday so Liam can join.\n\nAction items:\nFinish side plates by Tuesday\nConfirm grant budget with Grace"],
  [2, "Build session notes", "ethan", "Twelve people at the Saturday session. Elevator stage one is assembled and slides smoothly. Stage two needs new bearing blocks.\n\nNew members finished the safety refresher. Everyone signed the shop rules sheet."],
  [5, "Programming check-in", "arjun", "Drivetrain code compiles on the new WPILib beta. Path following works in simulation but overshoots the last waypoint on the real robot. Daniel is tuning the rotation PID next."],
];

const ROBOTS = ["Comp bot", "Practice bot", "Drivebase prototype"];
// Today's agenda, published, and tomorrow's, still a draft: [day, title, start, end, category, robots (by index), subteams, location].
const AGENDA: [number, string, string, string, string, number[], string[], string][] = [
  [0, "Stand-up", "15:30", "15:45", "meeting", [], [], "Shop"],
  [0, "Intake rebuild", "15:45", "18:00", "build", [0], ["manufacturing", "design"], "Shop"],
  [0, "Auto path tuning", "16:00", "17:30", "testing", [1], ["programming"], "Gym"],
  [0, "Drive practice", "18:00", "19:30", "drive_practice", [0], ["strategy-scouting"], "Gym"],
  [0, "Dinner", "17:30", "18:00", "break", [], [], "Cafeteria"],
  [1, "Wiring review", "15:30", "16:30", "build", [1], ["electrical"], "Shop"],
  [1, "Swerve module test", "16:30", "18:00", "testing", [2], ["programming", "design"], "Shop"],
];

if (process.argv.includes("--wipe")) {
  console.log(`seed-demo: removed ${await wipe()} demo documents.`);
  process.exit(0);
}
await wipe();
const batch = db.batch();
const admin = (await db.collection("users").where("role", "==", "mentor").limit(1).get()).docs[0]?.id ?? "demo-grace";
const uid = (k: string) => `demo-user-${k}`;

for (const [i, [id, name, color, description]] of SUBTEAMS.entries()) {
  const ref = db.doc(`subteams/${id}`);
  if (!(await ref.get()).exists)
    batch.set(ref, { name, color, description, discordChannelId: null, order: i, createdAt: ago(60), updatedAt: ago(60), demo: true });
}
for (const [k, name, role] of PEOPLE)
  batch.set(db.doc(`users/${uid(k)}`), {
    email: `${k}@example.test`, displayName: name, photoURL: null, role, disabled: false,
    createdAt: ago(90), lastLoginAt: ago(Math.floor(Math.random() * 5)), demo: true,
  });
for (const [k, name, subteamId, description] of PROJECTS)
  batch.set(db.doc(`projects/demo-project-${k}`), {
    name, description, subteamId, archived: false, createdBy: admin, createdAt: ago(40), updatedAt: ago(3), demo: true,
  });
// A few cards with several members, links, and a conversation, so the card view has something to show.
const EXTRA: Record<string, { also?: string[]; links?: [string, string][]; comments?: [string, string][] }> = {
  p2: {
    also: ["arjun"],
    links: [["PathPlanner docs", "https://pathplanner.dev/home.html"]],
    comments: [
      ["arjun", "The practice field is free Thursday after 6 if you want to tune on carpet."],
      ["daniel", "Perfect. I'll bring the laptop with the new paths."],
    ],
  },
  b3: {
    also: ["grace", "owen"],
    links: [["Grant budget (demo link)", "https://docs.google.com/spreadsheets/d/demo-grant-budget/edit"]],
    comments: [["maya", "Grace, can you send the budget numbers by Wednesday?"]],
  },
  p1: { links: [["WPILib 2027 beta notes", "https://docs.wpilib.org/"]] },
  c4: { also: ["maya"], comments: [["noah", "Down to twelve. I'll ask at Saturday's meeting."]] },
};
for (const [i, [k, title, subteamId, status, priority, start, due, project, who, deps = [], description = ""]] of TASKS.entries()) {
  const updated = ago((i * 7) % 11);
  batch.set(db.doc(`tasks/demo-task-${k}`), {
    title, description, subteamId, status, priority,
    startDate: start === null ? null : day(start), dueDate: due === null ? null : day(due),
    projectId: project ? `demo-project-${project}` : null,
    assigneeIds: [...(who ? [who] : []), ...(EXTRA[k]?.also ?? [])].map(uid),
    attachments: (EXTRA[k]?.links ?? []).map(([t, url], j) => ({
      id: `demo-link-${k}-${j}`, url, title: t, kind: url.includes("docs.google.com") ? "drive" : "link", addedBy: who ? uid(who) : admin, addedAt: Date.now() - 86_400_000,
    })),
    commentCount: EXTRA[k]?.comments?.length ?? 0,
    dependsOn: deps.map((d) => `demo-task-${d}`),
    order: i * 1024,
    createdBy: who ? uid(who) : admin, updatedBy: who ? uid(who) : admin,
    createdAt: ago(35), updatedAt: updated, completedAt: status === "completed" ? updated : null, demo: true,
  });
  for (const [j, [by, body]] of (EXTRA[k]?.comments ?? []).entries())
    batch.set(db.doc(`tasks/demo-task-${k}/comments/demo-comment-${j}`), { authorId: uid(by), body, createdAt: ago(2 - j * 0.5), demo: true });
}
for (const [i, [title, type, start, end, startTime, location, subteamId, description]] of EVENTS.entries())
  batch.set(db.doc(`events/demo-event-${i}`), {
    title, type, startDate: day(start), endDate: day(end), startTime, location, subteamId, description,
    createdBy: admin, createdAt: ago(20), updatedAt: ago(20), demo: true,
  });
for (const [i, [daysAgo, title, who, body]] of JOURNAL.entries())
  batch.set(db.doc(`journal/demo-journal-${i}`), {
    date: day(-daysAgo), title, body, authorId: uid(who), updatedBy: uid(who),
    createdAt: ago(daysAgo), updatedAt: ago(daysAgo), demo: true,
  });
for (const [i, name] of ROBOTS.entries())
  batch.set(db.doc(`resources/demo-robot-${i}`), { name, kind: "robot", archived: false, order: i + 1, createdAt: ago(30), updatedAt: ago(30), demo: true });
for (const d of [0, 1])
  batch.set(db.doc(`agendas/${day(d)}`), {
    date: day(d), status: d === 0 ? "published" : "draft", publishedAt: d === 0 ? ago(1) : null, publishedBy: d === 0 ? admin : null, updatedAt: ago(1), demo: true,
  });
for (const [i, [d, title, startTime, endTime, category, robots, subteamIds, location]] of AGENDA.entries())
  batch.set(db.doc(`agendaItems/demo-agenda-${i}`), {
    date: day(d), title, description: "", startTime, endTime, location, category, notes: "",
    resourceIds: robots.map((r) => `demo-robot-${r}`), subteamIds, rev: 1,
    createdBy: admin, updatedBy: admin, createdAt: ago(1), updatedAt: ago(1), demo: true,
  });
await batch.commit();
console.log(`seed-demo: added ${PEOPLE.length} people, ${PROJECTS.length} projects, ${TASKS.length} tasks, ${EVENTS.length} events, ${JOURNAL.length} journal entries, ${ROBOTS.length} robots, ${AGENDA.length} agenda entries.`);
