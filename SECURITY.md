# Security

Orbit Links treats pull requests as untrusted. A `pull_request` workflow uses
trusted code from the base commit and a read-only repository token. It
inspects the merge commit as data and never checks it out. The gate permits
one new regular UTF-8 orbit file in a configured slot. The checker reads the
pinned survey field, item spec and existing orbits from the base checkout. The final step
requires an accepted orbit verdict.

The orbit checker rejects invalid encoding, duplicate and prototype-related JSON
keys, and schema or fit violations. Limits include 8,192 bytes per orbit file,
two JSON container levels, 64 characters per number, 64 linked detections per
orbit, 33 named inventory slots and six field catalogues per verdict. Each
catalogue has a 1,200,000-byte cap and fixed detection and ephemeris limits.
Exceeding a limit or failing to compute a sky direction rejects the submission.
The geometry check measures a fit to the selected points and compares trajectories
at three dates. Authorship and uniqueness of a physical fit are outside that verdict.
[Checker rules and limits](docs/FORMAT.md)

Hosted merge enforcement requires the reviewed `desk-check` workflow, protected-path
review, and evaluation against the current base. The local checker result supplies
the file verdict. The independent audit left those hosted controls and the
real-Git path unverified. [Audit record](BREAK_REPORT.md)

Only the desk can remove a merged orbit, at the project's creator's request.
The gate checks the pull request author's ID against `desk_bot_id` on the base
branch, verifies the head is in this repository on a `desk/remove-<item>-<8 lowercase hex>`
branch, and verifies that exactly one existing slot file was deleted.

## Private reports

Use GitHub's private vulnerability reporting in the repository's Security tab
or contact the creator, `@msanchezgrice`, directly. Include the file path, the
smallest input you can share privately, the observed behavior and what you
expected.

The reporting scope covers the workflows, checker, registry, viewer and
trusted desk configuration. For a concern with the content or provenance of
an individual published orbit, contact the creator through the desk.
