import { readFileSync } from "node:fs";

// All course content lives here on the server. Free students get a copy with
// the Pro-only parts removed, so it never reaches their browser.
export const COURSES = JSON.parse(readFileSync(new URL("./courses.json", import.meta.url), "utf8"));

const FREE_BLANKS = 10; // fill in the blank questions free per course
const FREE_CHEAT = 2;   // cheat sheet sections free per course

function freeCourse(c) {
  const o = { ...c };
  if (c.cheat) o.cheat = c.cheat.map((s, i) => (i < FREE_CHEAT ? s : { h: s.h, items: [] }));
  o.blanks = c.blanks.map((b, i) => (i < FREE_BLANKS ? b : { id: b.id, text: "", answer: "", locked: true }));
  o.sa = c.sa.map((x) => {
    // Locked worked problems (MA129): keep the question, drop the solution.
    if (c.explain && !x.free)
      return { id: x.id, topic: x.topic, q: x.q, data: x.data, marks: x.marks, free: false, rubric: x.rubric.map(() => ({ pt: "", kw: [] })), model: "" };
    // Everything else: free students can attempt it, but the model answer is Pro.
    return { ...x, model: "" };
  });
  if (c.templates) o.templates = c.templates.map((t, i) => (i === 0 ? t : { title: t.title, when: t.when, tip: "", body: "", practice: null, locked: true }));
  return o;
}

export const contentFor = (pro) => {
  if (pro) return COURSES;
  const out = {};
  for (const k in COURSES) out[k] = freeCourse(COURSES[k]);
  return out;
};

export function findSa(course, id) {
  const c = COURSES[course];
  return c ? c.sa.find((x) => x.id === id) || null : null;
}

// Same marking instructions the site always used, built here so the full rubric
// and model answer never have to go to a free student's browser.
export const gradePrompt = (item, answer) =>
  "You are Professor Penguin, a fair, encouraging university marker. Mark the student's answer against the rubric. Reply with JSON only: " +
  '{"score":number,"hits":[true or false per rubric point, in order],"feedback":"2-3 sentences on what was good and what was missing","improve":"one concrete thing to do next time"}. ' +
  "For calculations and journal entries, give the mark for the right method and amount, accept equivalent account names, and do not penalise the same error twice.\n\n" +
  "Question (" + item.marks + " marks): " + item.q + (item.data ? "\nInformation given:\n" + item.data : "") +
  "\nRubric points:\n" + item.rubric.map((r, i) => i + 1 + ". " + r.pt).join("\n") +
  "\nModel answer: " + item.model + "\n\nStudent answer:\n" + answer;
