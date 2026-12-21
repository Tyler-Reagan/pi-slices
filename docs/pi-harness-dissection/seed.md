Consumer: /breakdown or /spec. Delete when: this idea ships and is logged, or the idea closes.

# Seed: Pi Harness Dissection

- **Outcome:** An explorable reference web app that teaches harness engineering by dissecting pi — guided orientation for the order of operations, then free exploration of real pi parts, with interactive visualizations attached to the source.
- **User:** The author first as the initial learner; also working engineers and pi users who want the foundational understanding needed to write effective extensions and skills.
- **Why now:** The author uses pi and its ecosystem but cannot yet judge whether a skill set (agent-primitives) is effective or read an extension (ponytail) and see its strengths and weaknesses — they want the grounding to become an effective agent engineer.
- **Success:** The learner can trace a message end-to-end through real pi code, find where an extension/skill hooks in, predict what the next model request contains after branching/compaction, and critically evaluate an existing extension or skill set well enough to guide its development.
- **Constraint:** Browser app in this repo; real pi source from a pinned snapshot of the latest release, bundled and advertised in the app; no enforced learning path — parts can be taken out and explored (the Miata approach). Center of gravity: agent loop, context assembly (prompt/skills/tools/compaction), session tree, extension event/registration API, with grounded examples (ponytail / agent-primitives).
- **Out of scope:** Not a pi user manual; not a live runtime or code-execution sandbox; not provider/auth, TUI rendering, or RPC/JSON plumbing; not a generic build-your-own-agent course; no claim of reaching nicobailon-level mastery.
