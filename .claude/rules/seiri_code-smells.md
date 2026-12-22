# Code Smells

> **Precedence**: repository instructions (CLAUDE.md, project rules) > repository conventions > this rule > seiri defaults. A smell is a reason to look, not a verdict. Applies to the code your change writes or edits.

## 1. Knowledge that changes together has one home

DRY: when your change edits the same rule in several product-code places (Shotgun Surgery, Duplicated Code, Repeated Switches), give it one home where this repository puts shared code and make the edited places use it. Code that only looks alike and changes for different reasons stays separate.

## 2. Behavior sits with the data it reads

A decision computed from another unit's fields belongs to that unit, unless it implements the reader's own contract (Feature Envy, Insider Trading, Message Chains). In signatures your change introduces, values that always travel together become one parameter (Data Clumps, Long Parameter List), and a value with rules of its own gets a type (Primitive Obsession).

## 3. The cure stays smaller than the smell

Remove the smells your change introduces; remove an existing one only when the request would otherwise repeat it; mention the others and leave them. An abstraction with a single use is Speculative Generality, unless it breaks a dependency cycle or is a type §2 calls for; a helper extracted for readability is not one.

---

**This rule is working if:** changing one fact edits one place, and no diff carries a refactor its request did not need. **This rule is wrong for you if:** a generator or framework dictates the shape — follow its shape and apply the rest inside it.
