# Asman agent guide

This file is for an AI coding agent. The person who received it does not need to know programming. Follow every step in order. Do the work yourself. Ask the person only for things an agent cannot do, such as signing in to GitHub or accepting a repository invitation.

## What this project is

Asman is a Persian, right-to-left dealership operations app. The live site is:

https://asman-online.vercel.app

The private GitHub repository is:

https://github.com/mobinkhorasani/asman-online

Production deploys automatically when a change lands on the `main` branch. Do not push directly to `main`. Put every change on a new branch, open a pull request into `main`, and wait until that pull request is merged. After the merge, Vercel builds and deploys `main`.

The demo login username is `demo.admin`. The password is not stored in this repository. Ask the repository owner for the password only when you need to sign in and check the live site.

## Rules

- Never commit passwords, tokens, `.env` files, `node_modules`, or `local-data-v2`.
- Never force-push, and never rewrite `main`.
- Never change the live Vercel project settings, domains, or environment variables unless the owner explicitly asks.
- Keep the current behavior unless the requested change requires otherwise. The app is Persian and RTL.
- Do not deploy by uploading files by hand. GitHub `main` is the deploy source.
- If a command fails, read the error, fix the cause, and retry. Do not skip a failed step.

## 1. Check that the tools exist

Run these commands. If `git` or `gh` is missing, install it, then run the checks again.

```bash
git --version
gh --version
```

## 2. Sign in to GitHub

The collaborator account must already have been invited to `mobinkhorasani/asman-online`, and that invitation must be accepted.

```bash
gh auth status
```

If this says you are not logged in:

```bash
gh auth login
```

Choose GitHub.com, HTTPS, and authenticate in the browser with the collaborator account. Then confirm access:

```bash
gh repo view mobinkhorasani/asman-online
```

If this fails with a permission error, stop and ask the owner to invite this GitHub account and to confirm the invitation was accepted.

## 3. Clone the project

Pick a normal working folder, then clone:

```bash
gh repo clone mobinkhorasani/asman-online
cd asman-online
git status
git branch --show-current
```

The current branch should be `main`.

## 4. Create a new branch

Do this before editing any file. Use a short English branch name that describes the task, with hyphens and no spaces.

```bash
git checkout main
git pull origin main
git checkout -b change-short-description
```

Example:

```bash
git checkout -b fix-login-label
```

Confirm the branch:

```bash
git branch --show-current
```

It must not print `main`.

## 5. Understand the code before changing it

Read these first:

- `AGENT-GUIDE.md` — this workflow
- `PROJECT_CONTEXT.md` — module map, data files, and behavior that must stay intact
- `launcher.cjs` — HTTP entry, login session, and module routing
- `online.cjs` — online startup
- `Dockerfile` — how Vercel builds the live container

Main areas:

| Area | Where to look |
| --- | --- |
| Login, users, roles, branches | `src/access.cjs`, `ui/shell.js`, `ui/shell.html` |
| Booking | `src/booking-access.cjs`, `booking/` |
| Parts | `src/parts.cjs`, `modules/parts-original.html` |
| Stopped vehicles | `src/vehicle.cjs`, `modules/vehicle-original.html` |
| Stock | `src/stock.cjs`, `src/stock-ui/` |
| Reports | `src/reports.cjs`, `src/reports-ui/` |

`seed/` is demo starter data for a fresh online boot. Do not replace it with real dealership data.

## 6. Make the requested change

Edit only the files needed for the request. Keep the Persian interface and the existing login and permission checks.

If you need to run the app locally:

```bash
npm ci --omit=dev --ignore-scripts
ASMAN_ONLINE=1 ASMAN_PORT=47844 node online.cjs
```

Then open `http://127.0.0.1:47844/health`. A healthy response contains `"ready":true`.

Local data is written under the path in `ASMAN_DATA_DIR`, or under `local-data-v2` if that variable is unset. Do not commit that folder.

## 7. Commit the change

```bash
git status
git diff
git add -A
git status
git commit -m "Describe the change in one sentence."
```

Before committing, check that the staged files do not include `node_modules`, `local-data-v2`, `.env`, or passwords.

## 8. Push the branch

```bash
git push -u origin HEAD
```

Do not run `git push origin main`.

## 9. Open a pull request into main

```bash
gh pr create --base main --title "Short title" --body "$(cat <<'EOF'
## Summary
- What changed
- Why it changed

## Test plan
- What you checked
EOF
)"
```

Print the pull request URL and give it to the person who asked for the change.

A pull request does not update the live site by itself. The live site updates only after the pull request is merged into `main`.

## 10. After the pull request is merged

The owner, or someone with merge permission, merges the pull request on GitHub. After the merge:

1. Open the Vercel project deployments, or wait a few minutes.
2. Open https://asman-online.vercel.app/health and confirm `"ready":true`.
3. Sign in and check the screen that was changed.

If the deployment fails, read the Vercel build log, fix the problem on the same branch, commit, and push that branch again. The pull request updates automatically.

## 11. Start the next task

When a new change is requested, do not reuse an old branch. Start again from updated `main`:

```bash
git checkout main
git pull origin main
git checkout -b another-short-description
```

Then repeat steps 5 through 10.
