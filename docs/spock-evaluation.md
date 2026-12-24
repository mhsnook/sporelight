# Would spock help here?

An evaluation written on 19 December 2026, beside the inventory in [state-machines.md](state-machines.md). It is a recommendation, not a decision.

## What spock is

[spock](https://github.com/leostera/spock) is a model checker with its own small specification language. It is not a state machine library for application code, and nothing in the app would import it.

- **`spock check`** takes a spec (a state, the steps that change it, and properties that must hold), tries every reachable state of a small model, and prints the shortest run that breaks a property.
- **`spock trace`** takes a log of what the real code did, one JSON line per step, and reports the first step that the spec does not allow.
- **`vitest-spock`** wraps `spock trace` as a Vitest matcher (`expect(trace).toConformTo(...)`), with a bridge for tests that run in `workerd` through `@cloudflare/vitest-plugin`, which is how this repo's Worker tests run.

The packages on npm are `spock-cli` and `vitest-spock`, both at 0.18.0. There is no package named `@leostera/spock`.

## What was tried

`spock-cli` 0.18.0 was installed in a scratch folder (outside this repo) and run in the cloud sandbox this was written in. A spec of what was then the first interaction in the inventory's list ("a role change rewrites what counts as checked") was written in a few minutes and checked in under a second. That interaction has since been closed by storing editors' decisions (section 10a of the inventory), and the list now opens with a different one:

```rust
// One act on one question. People review it, and an editor can change anyone's role.
// The page shows the act as checked when some review of it is by a person whose
// role is editor today (reviewerTiers and editorsVerdict in src/lib/build-tracker.ts).

type Person;

type Role = | Member | Editor

struct State {
    role: Map<Person, Role>,
    reviewed: Set<Person>,
    // True once someone reviewed the act while they were an editor.
    editor_looked: Bool,
}

impl State {
    action init() -> State {
        State { role: { p -> Member for p: Person }, reviewed: {}, editor_looked: false }
    }

    action review(self, p: Person) -> State {
        require !(p in self.reviewed);
        Self { ..self, reviewed: self.reviewed | {p}, editor_looked: self.editor_looked || self.role[p] == Editor }
    }

    action promote(self, p: Person) -> State {
        require self.role[p] == Member;
        Self { ..self, role: self.role.update(p, Editor) }
    }

    action demote(self, p: Person) -> State {
        require self.role[p] == Editor;
        Self { ..self, role: self.role.update(p, Member) }
    }

    action next(self) -> State {
        any p: Person { self.review(p), self.promote(p), self.demote(p) }
    }

    fn shown_as_checked(self) -> Bool {
        exists p: Person { p in self.reviewed && self.role[p] == Editor }
    }

    // The page never says an editor checked something no editor looked at.
    fn checked_means_an_editor_looked(self) -> Bool {
        !self.shown_as_checked() || self.editor_looked
    }

    // Once shown as checked, an act stays so.
    fn checked_stays_checked(self, next: State) -> Bool {
        !self.shown_as_checked() || next.shown_as_checked()
    }
}

model role_read_today {
    type Person = {ana, ben};
    init = State::init;
    next = State::next;
    invariants = [State::checked_means_an_editor_looked];
    deadlock = false;
    expect = invariant(State::checked_means_an_editor_looked);
}

model demotion_unpublishes {
    ..role_read_today;
    invariants = [];
    step_properties = [State::checked_stays_checked];
    expect = step_property(State::checked_stays_checked);
}
```

Both properties fail, with the shortest run printed:

```
error: invariant State::checked_means_an_editor_looked is violated
  1  State::init
  2  State::review(ana)
  3  State::promote(ana)
       role[ana] = Editor

error: step property State::checked_stays_checked is violated
  1  State::init
  2  State::review(ana)
  3  State::promote(ana)
  4  State::demote(ana)
       role[ana] = Member
```

That is the same finding the inventory reached by reading the code: a member's old reviews become editor-checked when the member is promoted, and an editor's published work reads as unchecked when they are demoted. The spec is a model of the rule, written from the code by hand. It was not connected to the code, and `spock trace` and `vitest-spock` were not tried.

## Where it would pay

The inventory splits the machines into pure functions over synced rows and machines that involve several writers, ordering or time. A model checker earns its keep on the second kind, and on design questions that have not been built yet.

1. **Trust and roles (sections 10, 11, 24; issues #53 and #57).** What should happen to a person's past reviews when they are promoted, demoted, deactivated or reactivated is an open design question with several options per case. A spec lets each option be stated as a rule and checked against properties such as "nothing reads as editor-checked unless an editor looked at it" before any of it is built. This is the strongest case, because the design is still open and the cost of getting it wrong is public.
2. **A position set by hand (section 15).** The keep, lift or set decision is only offered when a reading on the card's own question points across. A reading that reaches the parent through a measure raises nothing. A spec with one parent, one measure and one set position would show which sequences leave a set position contradicted with nobody asked.
3. **Intake and the queue (sections 16, 17, 31).** `propose` checks and then writes across awaits, two editors can act on one card, and a proposal's stored status can disagree with the verdict worked out from reviews. These are interleavings, which is what a model checker enumerates.
4. **The archive attempt and the news run (sections 19, 20, 21).** Back-off, a job polled across runs, a manual request on the same rows, and two states the inventory found that are never left. A liveness property ("every source due for a copy is eventually tried again") would find those.
5. **The two stores of an account's role (section 24).** Better Auth's table and the public `people` copy are kept in step by hooks, with two paths where one failure leaves them apart.

For items 3 to 5, `vitest-spock` could later check the Worker's real steps against the spec inside the existing `test/worker/` suite. That needs each step to log its action and the state after it, which is new instrumentation.

## Where it would not pay

- **The pure derivations**: the dated-row stage, open or closed, standing, footing, what the reviews come to, the feed. They are functions of rows and a day, most have unit tests beside them, and they have no interleavings to explore. A spec would restate the function in a second language. If more confidence is wanted there, property-based tests against the real functions are cheaper and cannot drift.
- **Rules that hold only because a form never does otherwise** (one holder per seat, a certain claim names no contest, kind against weight). The inventory already names them. The fix is a constraint or a check in the Worker, not a model.
- **UI flows** held in component state.

## Costs and risks

- **A second language and a second source of truth.** A spec that is only checked against itself says nothing about the code. It stays honest only if someone keeps it in step, or if traces from tests are checked against it.
- **It is new and moving fast.** The first npm release was on 2 December 2026, and there were six minor versions in the twelve days after. The CLI, the Vitest package and the specs must be on the same release. This repo holds new releases back a day (`minimumReleaseAge`), which is compatible, but upgrades will be frequent and can change syntax.
- **Size.** `spock-cli` unpacks to about 198 MB, because it bundles a binary for every platform. It would be a dev dependency only and never reach the Worker or the browser.
- **Modelling the data.** The app's state is rows in D1 plus values worked out in the browser. A useful spec picks three or four fields and two or three people. Choosing that projection is the real work, and a poor choice gives a spec that passes and proves little.

## Recommendation

Adopt it narrowly, for design work first:

1. Before building #57 and the rest of #53, write one spec of reviews, tiers and account changes, with the options under discussion as separate models, and settle the rules there. Keep it in `spec/` and run `spock` in CI so the agreed rules cannot regress silently.
2. If that proves useful, add a spec for the position set by hand (section 15) and one for intake (section 16).
3. Only then consider `vitest-spock` traces from `test/worker/`, starting with the archive attempt, which is the most self-contained machine with retries.

Do not model the pure derivations, and do not treat a passing spec as evidence about the code until traces are wired.
