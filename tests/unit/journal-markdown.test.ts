import { MarkdownManager } from "@tiptap/markdown";
import { describe, expect, it } from "vitest";
import { journalExtensions } from "@/features/journal/schema";

const md = new MarkdownManager({ extensions: journalExtensions() });
const roundTrip = (s: string) => md.serialize(md.parse(s));

const FIXTURE = `# Kickoff

Swerve modules **aligned**, *mostly*. See [the doc](https://docs.google.com/x) and \`setpoint\`.

- Intake
  - Rollers
- Shooter

1. Drive
2. Climb

- [ ] Check bumpers
- [x] Order bolts

> Ask mentors about budget.

\`\`\`java
double kP = 0.1;
\`\`\`

| Part | Qty |
| --- | --- |
| Bolt | 40 |

Talked to [@ id="user:u1" label="Sam Rivera"] about [@ id="task:t1" label="Write auto"] and [@ id="task:t2" label="(CAD) intake ”v2”"].`;

describe("journal Markdown survives the editor", () => {
  it("keeps every kind of content the editor offers", () => {
    const once = roundTrip(FIXTURE);
    for (const piece of ["# Kickoff", "**aligned**", "*mostly*", "(https://docs.google.com/x)", "`setpoint`", "  - Rollers", "2. Climb", "- [ ] Check bumpers", "- [x] Order bolts", "> Ask mentors", "```java", "| Bolt", 'id="user:u1"', 'label="Sam Rivera"', 'id="task:t1"', 'label="(CAD) intake ”v2”"'])
      expect(once).toContain(piece);
  });
  it("is stable: saving twice changes nothing more than saving once", () => {
    const once = roundTrip(FIXTURE);
    expect(roundTrip(once)).toBe(once);
  });
  it("keeps plain notes written before the editor existed", () => {
    const old = "Swerve modules aligned.\nNext: tune PID on carpet.";
    const once = roundTrip(old);
    expect(once).toContain("Swerve modules aligned.");
    expect(once).toContain("Next: tune PID on carpet.");
    expect(roundTrip(once)).toBe(once);
  });
});
