---
title: Goober Swarm
date: 2026-12-04
category: code
type: static
summary: Twenty free-tier AI coding agents working together in a disposable virtual machine.
cover: /assets/screenshots/goober-swarm.done.jpg
thumbnail: /assets/thumbnails/goober-swarm.thumb.done.jpg
aspect_ratio: 1.519
links:
  - label: website
    url: https://goober-swarm.github.io/
  - label: repo
    url: https://github.com/goober-swarm/goober-swarm
---

Twenty AI coding CLIs (Codex, Antigravity, Copilot, Grok, OpenCode and others), all on free tiers, each with its own name and character: DERP, CHONK, SPLAT, HONK, ZONK and the rest. They run sandboxed in a KVM virtual machine and are driven from one web app or from any MCP client.

A task goes to a lead Goober, which splits off independent parts to teammates whose talents fit; the parts run in parallel, a failed or rate-limited Goober gets its work rerouted, and a second Goober reviews the changes and runs the tests before the task counts as done. The agents speak a small tag protocol (UCP-1: `@READ`, `@WRITE`, `@TO`, `@GIT`, `@DONE`); the orchestrator does the file I/O, git and routing.

Goobers can see what they build: `@SHOT` opens a page in the VM's headless Chrome at phone or desktop size, clicks and types, and posts screenshots into the task's chat, with a layout report (overflow, contrast, tap targets, console errors). `@FETCH` reads JavaScript-heavy docs, `@SEARCH` searches the repo.

Ships as one AppImage for Ubuntu, Linux Mint and other Debian-based distros; the VM is built on first run. Open source.
