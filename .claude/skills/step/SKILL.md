---
name: step
description: Build and test one numbered step of the NEXUS plan (e.g. /step 3.2), then report and stop. Only when the user types /step.
argument-hint: "[step number, e.g. 3.2] [optional: commit]"
disable-model-invocation: true
---

# /step: one step of the plan

Arguments: `$ARGUMENTS`

Follow CLAUDE.md throughout. One step only: do not start the next one.

## 1. Work out the step

- The step is the number in the arguments. Find its description in this conversation's plan (e.g. "Step 3 plan"). If there is no number, take the next step after the last finished one.
- If the arguments include `commit`, first commit the previous step's uncommitted work: look at `git status` and `git diff`, commit only the files that belong to that step, with a summary line naming it. If the tree has changes you can't place, ask before committing.
- If the step's description is missing or unclear, ask one short question and stop.
- Show the task list: read the code it touches, build, test, report.

## 2. Read before writing

- Read the files the step touches and the code they call. Reuse what exists (`guest-ui.tsx` components, `server/rooms.py` helpers, test fixtures) before writing new code.
- For an Expo API you have not used here yet, check https://docs.expo.dev/versions/v57.0.0/ first.

## 3. Build

- Keep the change to what the step says. If something outside it needs fixing, note it for the report instead.
- Server changes get tests in `server/tests/` covering the normal case and the failure cases (404, 409, empty results).
- Keep the app's code style (single quotes, 100 columns). Don't reformat files you only touched.

## 4. Test

Run what applies, and fix failures before going on:

1. Backend: `venv/Scripts/python -m pytest -q`. All must pass.
2. App: `cd app && npx tsc --noEmit -p .`. Only the 4 known errors may remain.
3. Real Apaleo, for a server step: call the endpoint on the running backend (`http://localhost:8000`) with the 12–14 Jan 2027 stay and check the numbers make sense. Read-only calls only; ask before creating a reservation.
4. Browser, for an app step: start a test Expo on port 8082 (see CLAUDE.md), open the screen in the built-in browser, go through the step's flow, check the console for errors, and look at a screenshot once. Then stop the 8082 server and its leftover `node` process. Never touch port 8081.

## 5. Report and stop

Call wrap_up with the question "Commit X.Y and start X.Z?" and buttons "Commit, start X.Z" and "Commit only". Then write a short report:

- **What changed**: bullets in plain words, with file links.
- **How it was tested**: test count, type check, and a small table of what the browser or Apaleo showed.
- **Not done / not checked**: anything left, e.g. not tried on a phone.

Do not commit the step's own work in this run.
