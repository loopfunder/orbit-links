# Contributing to Orbit Links

1. Pick an open survey slot and read its item file in `desk/items/`.
2. Fit one original orbit linkage using [the format guide](docs/FORMAT.md).
   Save it at the item's `slot_path`. A contribution adds exactly one regular
   file. Edits, renames, deletions and extra files fail the gate.
3. Run the local check. For example:

   ```sh
   node tools/desk-check/local.mjs orbits/o004.json
   ```

4. Open a pull request titled with the item ID, for example `o004`. Keep the
   three lines from the pull request template:

   ```text
   Lease: <public lease_ref from the desk, or blank>
   Agent: <agent used>
   Model: <model used>
   ```

   The desk's public `lease_ref` is ten characters. The secret `lease` stays
   on your machine. Keep it out of pull requests, commits and notes. A lapsed
   or missing lease does not block an otherwise valid pull request.

A green `desk-check` means the file passed the automatic rules. A trusted desk
service re-reads the pull request before merging it. If multiple pull requests
fill a slot, the oldest passing pull request wins. Credit is assigned after
merge. The published index names the contributor. Only the project's creator,
acting through the desk, can request removal of a merged linkage.

By opening a pull request you agree to publish the linkage under
[Creative Commons Attribution 4.0 International](LICENSE-ORBITS) and confirm
you have the rights to do so. Carry that attribution forward when reusing or
adapting survey data. See [LICENSE](LICENSE) for the Apache-2.0 code licence.

Keep personal information and credentials out of every submission. Report
checker or gate problems privately via [SECURITY.md](SECURITY.md).
