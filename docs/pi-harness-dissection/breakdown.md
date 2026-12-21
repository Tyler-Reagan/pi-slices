Consumer: /spec. Delete when: this idea ships and is logged, or the idea closes.

# Breakdown: Pi Harness Dissection

## Big idea
A field guide to harness engineering using pi 1.10.0 as the case study. Each chapter walks real source, places itself on one canonical **turn map**, and ends with a **lab**.

- **Turn map:** one fixed HTML diagram of pi's order of operations (input → `before_agent_start` → context assembly → `context` → `before_provider_request` → model → tool calls → `tool_result` → loop/stop → compaction, session tree). Stable node IDs; each node cites source. Base: the lifecycle diagrams in pi's `docs/extensions.md`.
- **Lab:** a concrete setup, a written prediction of the next model request, then a check against (a) an answer key derived from source and (b) the real payload captured by a tracer extension.
- **Tracer:** a small pi extension in this repo that logs extension events and the `before_provider_request` payload to JSONL. Running it confirms answer keys against reality, catches drift past 1.10.0, and is itself an extension-writing exercise.

Chapters: loop, context assembly, tools, session tree, compaction, extensions & skills, case study (ponytail / agent-primitives mapped onto the turn map — mechanics, not critique).

## Current slice
"The loop": chapter 1 + the turn map + the tracer + lab 1.
- `turn-map` HTML (visual_explainer prototype) covering the loop nodes, each linked to pi 1.10.0 `file:line`.
- Chapter 1 (markdown): one user message → model → `bash` tool call → result → second model request → stop, walked through source.
- Tracer extension capturing events + provider payloads to JSONL.
- Lab 1: predict turn 2's request after a `bash` call; check against source answer key and a captured trace.

## Why it stands alone
The loop is the foundation every other chapter builds on, and this slice teaches it end to end with a verified answer. The map and tracer are reused unchanged by later chapters.

## Not in this slice
- Chapters 2–7, including session tree, compaction, and the case study.
- Case-study overlay template (a reusable form for mapping an extension onto the turn map) — nice-to-have; revisit after the case-study chapter shows the need.
- Own visual identity — visual_explainer styling is fine for prototypes.

## Done when
- Turn map renders as HTML; every node cites pi 1.10.0 `file:line`.
- Chapter 1 traces one message through the two-turn loop with citations.
- Tracer, loaded with `pi -e`, writes a JSONL trace containing both provider payloads of lab 1.
- Lab 1's answer key matches the captured turn-2 payload; any mismatch is explained in the answer key.

## Status
active 01-the-loop — basic version in labs/01-the-loop (tracer + renderer + lab 1); chapter prose and turn map still to do

## Shipped log
- none yet
