#!/usr/bin/env bash
# BriefReady -> GitHub (Mac / Linux)
set -e
cd "$(dirname "$0")"
printf "GitHub username: "; read -r USERNAME
printf "Repo name [briefready]: "; read -r REPONAME
REPONAME=${REPONAME:-briefready}
git init
git add -A
git commit -m "BriefReady - full app (Vercel + Cloudflare ready)"
git branch -M main
git remote remove origin 2>/dev/null || true
git remote add origin "https://github.com/$USERNAME/$REPONAME.git"
echo "Password ki jagah Personal Access Token daalo."
git push -u origin main
echo "Done -> https://github.com/$USERNAME/$REPONAME"
