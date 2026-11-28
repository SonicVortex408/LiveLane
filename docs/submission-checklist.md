# Submission checklist (Configure 2026 rules v1.1, section 10)

Deadline: **Sun 29 Nov, 11:59 PM IST** (the form's timestamp counts). Target: submit by 8 PM.
The team leader submits the Google Form pinned in #announcements. Posting in Discord is not a submission.

## The form needs

- [ ] 01 Team ID, team name (`sherlock-codes`), members, leader's contact
- [ ] 02 Title (**LiveLane**), short description, target user, mobility problem
- [ ] 03 Condense pipeline: per the mentor (Discord, 28 Nov), judges use the pitch video, so no access setup is needed. Write "Shown in the demo video; workspace SherlockCodes"
- [ ] 04 Architecture diagram: `docs/architecture.png` (link to it on GitHub)
- [ ] 05 Demo video ≤ 5 min, on a link that opens without sign-in (script: `docs/pitch-script.md`)
- [ ] 06 Public GitHub URL + the **full commit SHA** to judge (`git rev-parse HEAD` on `main`)
- [ ] 07 README: setup, dependencies, config variables (no secret values), data generator, how to reproduce ✅
- [ ] 08 Write-up: problem, solution, how Condense is used, tech stack, challenges, limitations, next steps (README sections) ✅
- [ ] 09 Declarations: reused code/assets, licences, AI tools, outside help (README) ✅
- [ ] 10 Optional: live app link (not needed: the dashboard runs locally)

## The video must show (section 10)

- [ ] the mobility scenario
- [ ] the input events (Kafka portal → Messaging, or the simulator logs)
- [ ] the Condense pipeline running (canvas with 4 green blocks + logs)
- [ ] the transformed output (zones/alerts)
- [ ] what the user sees (dashboard, driver's-eye panel, voice)
- [ ] **say which parts are simulated** (all vehicle data)

## Before submitting

- [ ] No API keys, tokens, passwords or personal data in the code **or history** (checked 28 Nov: clean)
- [ ] Revoke any exposed token (the GitHub token pasted during setup must be **deleted**)
- [ ] LICENSE (MIT) with the right name
- [ ] Repo public ✅, opens in a private window
- [ ] Video, pipeline and diagram links open for someone outside the team
- [ ] All 4 Condense apps green; ≤ 10 connectors in the workspace (we have 4)
- [ ] Save the receipt (submission ID, timestamp, commit SHA, "complete")

## After submitting

- Don't push changes expecting them to count: judges use the submitted SHA.
- Don't replace the video or change how the live app behaves.
- Optional: post on LinkedIn/Instagram with **#Configure26**, tagging Zeliot (RealZeliot) and @condense.io.
- Keep the repo public until winners are announced (by Wed 2 Dec).
