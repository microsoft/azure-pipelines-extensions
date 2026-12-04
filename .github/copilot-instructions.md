# Extension versioning

- When a change affects a publishable extension under `Extensions/<Name>/`, ensure its `Src/vss-extension.json` version is higher than both the production and test Marketplace versions.
- Every task in every publishable extension must use exactly the same `Major`, `Minor`, and `Patch` version as its parent extension's `Src/vss-extension.json`. When an extension version changes, update the version in every task's `task.json` under that extension, not only the task being changed, then run `gulp build` to regenerate each corresponding `task.loc.json`. Verify that every task's `task.json` and `task.loc.json` both exactly match the parent extension version. Extension version sync does not update task versions.
- Do not guess Marketplace versions or bump the extension patch number manually. From the repository root, run `gulp build --syncVersions <ExtensionName>` for each affected extension. For shared publication infrastructure changes that affect all extensions, use `gulp build --syncVersions all`.
- The sync command requires Azure CLI authentication to query Marketplace versions and is for local development only; never run it in CI. Review and include the resulting `vss-extension.json` changes with the extension changes.
- If Azure CLI or Marketplace access is unavailable, explain that the version could not be synchronized. CI performs the final version check.
- See the versioning guidance in `README.md` for command examples and authentication details.
