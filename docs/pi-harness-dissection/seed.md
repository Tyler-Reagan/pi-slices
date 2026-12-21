Consumer: /breakdown or /spec. Delete when: this idea ships and is logged, or the idea closes.

# Seed: Pi Harness Dissection

- **Outcome:** A field guide that teaches agent and harness engineering fundamentals through a case study of pi 1.10.0: short chapters on real source, one canonical turn map rendered as HTML, and labs checked against a live trace of the harness.
- **User:** The author first; also engineers and pi users who want enough grounding to write and reason about extensions and skills.
- **Why now:** The author uses pi and its ecosystem but cannot yet explain how an extension (ponytail) or skill set (agent-primitives) actually changes what the model sees.
- **Success:** The learner can trace a message through real pi code, name where an extension or skill hooks in, and predict the next model request — then confirm the prediction against a captured payload.
- **Constraint:** Pinned pi 1.10.0 source with `file:line` citations. Chapters in markdown; the turn map as rendered HTML (prototyped with visual_explainer; own styling later). A small tracer extension captures real payloads for labs. Fundamentals first — every addition must serve grasping them.
- **Out of scope:** 3D or metaphor-driven UI; a pi user manual; provider/auth, TUI, RPC plumbing; a build-your-own-agent course; critique of extensions (case studies describe mechanics only).
