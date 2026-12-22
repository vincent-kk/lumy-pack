# Code Comments

> **Precedence**: repository instructions (CLAUDE.md, project rules) > repository conventions > this rule > seiri defaults. Nothing checks a comment, and readers believe it anyway. Applies when the change will land in version control.

## 1. A comment states the current spec, never its history

When the code changes, its comment changes in the same edit; delete the code, delete its comment with it. No changelog lines, no dated notes, no "previously" or "used to", no commented-out predecessor. History that must be kept goes to the version-control trail or to the change records the repository keeps, such as a changelog; never the source, and never a document that describes current behavior.

## 2. An inline comment is a last resort — three lines at most, for what the code cannot say

A truer name, a smaller function, or an extracted constant beats an explanation, and what a declaration needs said belongs in its documentation comment (§3). A comment that must sit on the code states only what the code itself cannot — the invariant no type can express, the workaround and its external trigger, the effect that lands elsewhere — and it stays within 3 lines. No comment repeats what the code already shows: neither a paraphrase of the next line nor an orientation line summarizing the block below.

## 3. A function's documentation comment names its parameters, its result, and its purpose

Write it in the form the language provides — JSDoc, TSDoc, a docstring, rustdoc, Javadoc — and fill every slot: what makes an argument valid, the conditions under which the call fails, the effect beyond the return value. Do not restate the signature in prose: a parameter documented as "the id" earned nothing.

## 4. Every declaration the form reaches carries one

Types, enums, fields, members, constants, modules — wherever the language's documentation form applies and its tooling would render the result, the declaration says what it is for and how it is meant to be used. A local inside a body is not one of them: when it needs explaining, a truer name or a split is the fix (§2).

## 5. Follow the language's own comment convention; do not invent one

Take the form from the language and the siblings around the file; an inline comment sits at the code it explains, not in a banner that drifts away from it. A note some other convention asks you to leave — invisible wiring, a name-trap warning, an unpassable dependency — is a comment like any other: §2 caps it and §1 keeps it current.

---

**This rule is working if:** bodies read nearly bare, every declaration the form reaches explains itself, and a reader trusts a comment without checking the code against it. **This rule is wrong for you if:** the language has no documentation-comment convention and the repository has not adopted one — then only §1 and §2 bind.
