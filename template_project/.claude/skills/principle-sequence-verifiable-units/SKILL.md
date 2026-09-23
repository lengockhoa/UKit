---
name: principle-sequence-verifiable-units
description: Break work into small units, each ending in a verifiable state. Apply when planning multi-step changes.
disable-model-invocation: true
---

# Sequence Verifiable Units

**Why:** A large unverified change fails as a whole and localizes nothing. Small units that each end green isolate failure to the last step and keep the work resumable.

- Order work so every unit ends in a state you can check.
- Verify each unit before starting the next — errors compound silently otherwise.
- Keep each unit independently revertable.
- The unit boundary is where evidence is collected, not where the todo item happens to end.

**Test:** At any point in the sequence, the last completed unit has concrete evidence it works.
