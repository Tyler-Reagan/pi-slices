Consumer: /spec. Delete when: this idea ships and is logged, or the idea closes.

# Breakdown: Pi Harness Dissection

## Big idea
An explorable 3D reference that teaches harness engineering by dissecting real pi source. A help-desk world makes the mechanics visible: the ticketing system and back office are pi, a fresh rep in a sealed booth is the stateless model, the case wall is the session tree, the freshly printed packet is the assembled request, back-office windows are host-side tools, and staff with master keys are extensions. Guided orientation for the loop, then free exploration of real parts with source attached.

## Current slice
"Agent loop at the help desk": a static, explorable-at-rest low-poly 3D office diorama with:
- case wall holding one straight thread (a user note, a tool result, a final reply)
- printer bench that assembles a fresh printout each turn: policy header, active thread, blank request forms (tool schemas), knowledge-base index (skill titles only)
- sealed rep booth where a visibly new rep appears each turn, reads only the printout, and emits a reply plus a Workshop request
- two back-office windows: Records (read) and Workshop (bash), which actually perform the requested work
- inert, labeled checkpoint markers for extension events, showing where staff can intercept the loop
- `pi 1.10.0` badge and snapshot provenance

Clicking any object opens an x-ray panel with a real pi 1.10.0 TypeScript excerpt from a committed snapshot and the data object for that step. An optional two-reply replay shows: user note → fresh printout → Rep 1 requests a bash run → Workshop executes and result is pinned → case is reprinted with the result → a new rep reads the new printout and replies → ticket goes idle. The reprint animates every turn. Static frontend, no backend, no external 3D assets.

## Why it stands alone
One complete turn from customer note to fresh rep reply ships as a working reference: every agent-loop mechanic is visible, source-cited, and explorable. It needs no deferred behavior, backend, or placeholder screens.

## Not in this slice
- Branching, fork/clone, and compaction — the session-tree mechanics get their own slice once the loop is solid.
- Parallel tool animation, steering, follow-up, and abort timings — the two-reply sequential path shows stateless rebuild without them.
- Filled extension staff, hook behaviors, full skill article fetch, prompt templates — deferred until the extension/skill parts of the reference.
- Live pi runtime, arbitrary user prompts, provider/auth integration — out of seed scope; the slice uses a pinned snapshot and a scripted replay.

## Done when
- `npm run build` succeeds and the static site renders the diorama with no backend; every object is selectable by mouse and from a keyboard-accessible list.
- Every x-ray panel shows real pi 1.10.0 source loaded from the committed snapshot, with file path and line range; no excerpt comes from a live local install.
- Replay visibly shows a new rep and a freshly printed packet for the second reply, with the bash result from turn one present in the turn-two printout.
- An automated check asserts each printout equals the active thread + policy header + request forms + KB index derived from case-wall state.
- The app displays the pinned `pi 1.10.0` version and snapshot provenance, and contains no "coming soon" or placeholder UI.

## Status
active 01-agent-loop-dissection

## Shipped log
- none yet
