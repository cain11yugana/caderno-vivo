# Security Specification — Caderno Vivo

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections belongs exclusively to `userId == request.auth.uid`.
2. Every write requires an authenticated, email-verified user (`request.auth != null && request.auth.token.email_verified == true`).
3. Every subcollection document (`sources`, `quizzes`, `flashcards`, `mindmaps`, `podcasts`, `reviews`) must verify via `exists()` on create that its parent notebook exists under `/users/{userId}/notebooks/{notebookId}`, and `incoming().notebookId == notebookId` and `incoming().ownerId == userId`.
4. `ownerId`, `notebookId`, and `createdAt` are immutable after creation.
5. `createdAt == request.time` on create and `updatedAt == request.time` on update.
6. All bounded strings enforce `.size()` limits, all document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128`), and all lists enforce `.size()` limits.
7. Terminal state locking: once a `ReviewSession` reaches `status == 'completed'`, no further updates are permitted.

## 2. The "Dirty Dozen" Malicious Payloads (Expected: PERMISSION_DENIED)
1. **Cross-Tenant Read/List**: User B attempts to `list` `/users/userA/notebooks`.
2. **Identity Spoofing on Create**: User B creates `/users/userA/notebooks/nb1` with `ownerId: "userA"`.
3. **Owner Mismatch Inside Own Path**: User A creates `/users/userA/notebooks/nb1` with `ownerId: "userB"`.
4. **Shadow Field Injection**: User A creates a notebook with an extra undeclared field `isAdmin: true`.
5. **Orphaned Subcollection Write**: User A creates `/users/userA/notebooks/nonexistent/sources/s1` when `nonexistent` notebook does not exist.
6. **ID Poisoning**: User A attempts to create a notebook with document ID `"a".repeat(200)` or `"bad/id$1"`.
7. **Timestamp Forgery**: User A creates a notebook with a backdated `createdAt` timestamp instead of `request.time`.
8. **Immutable Field Tampering**: User A updates a source trying to change `notebookId` or `ownerId`.
9. **Unbounded Array / Denial of Wallet**: User A creates a `MindMap` with 500 nodes or a 250KB title string.
10. **Unverified Email Write**: An authenticated user with `email_verified: false` attempts to create a notebook.
11. **Terminal State Bypass**: User A updates a `ReviewSession` whose existing `status` is `'completed'`.
12. **Type Poisoning on Whitelisted Update**: User A updates `Notebook` `title` with a boolean `true` instead of a string.
