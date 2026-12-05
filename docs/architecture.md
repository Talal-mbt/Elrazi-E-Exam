# Architecture and exam lifecycle

## Separate systems
Elrazi E-Exam is a standalone university examination product. Ultimate Medical is not imported or connected. Elrazi Digital Core remains a separate university system and may integrate later through an authenticated, versioned server-to-server API.

## Main modules
- Student Exam Portal: assigned examinations, identity summary, timed exam, submission and published results.
- Elrazi Control Center: student provisioning, academic scope, question review, exam setup, attempt monitoring, result approval and publication.
- Exam API: eligibility, attempt creation, question snapshots, deadlines, answer saving and grading.
- PostgreSQL: authoritative academic and examination state.
- Private object storage: identity photographs and confidential attachments.

## Lifecycle
1. The server validates the authenticated student, enrollment, optional exam assignment and allowed attempts.
2. An attempt freezes the selected 200 approved questions and displayed options.
3. The browser receives question text/options and the selected answer only. Correct-option identifiers and explanations stay server-side.
4. The database deadline is authoritative; the client countdown must be synchronized to server time.
5. Answer saves use version checks and unique request IDs to avoid silent overwrites and duplicate mutations.
6. The server grades the frozen snapshot. Each correct answer earns 0.5 marks; wrong and unanswered answers earn 0.
7. The result is created as pending approval. Approval and publication are distinct administrative actions.
8. A student may view only a published result belonging to their own student record.

## Grade bands
| Grade | Score |
|---|---:|
| A | 90–100 |
| B | 80–89 |
| C | 70–79 |
| D | 50–69 |
| F | Below 50 |

## Current implementation boundary
The student and Control Center screens are interactive previews, not a live exam service. The SQL migration and exam Edge Function are the initial server foundation. Production use still requires university-controlled student provisioning, administrator sign-in and MFA, scoped admin APIs, approval/publish workflows, hosting secrets, backups, restore tests, integration tests, security review and concurrency testing for the 20,000-student target. No capacity claim is made before load testing.
