# Extension versioning

- When a change affects a publishable extension under `Extensions/<Name>/`, ensure its `Src/vss-extension.json` version is higher than both the production and test Marketplace versions.
- For each changed task, update its `task.json` version following the contribution guidelines in `README.md`. Run `gulp build` to regenerate `task.loc.json` and ensure its version exactly matches `task.json`. Task versions and the extension version in `vss-extension.json` are independent; do not force them to match. Extension version sync does not update task versions.
- Do not guess Marketplace versions or bump the extension patch number manually. From the repository root, run `gulp build --syncVersions <ExtensionName>` for each affected extension. For shared publication infrastructure changes that affect all extensions, use `gulp build --syncVersions all`.
- The sync command requires Azure CLI authentication to query Marketplace versions and is for local development only; never run it in CI. Review and include the resulting `vss-extension.json` changes with the extension changes.
- If Azure CLI or Marketplace access is unavailable, explain that the version could not be synchronized. CI performs the final version check.
- See the versioning guidance in `README.md` for command examples and authentication details.
