# Azure Pipeline extensions for Azure DevOps

This repository is a common place for some extensions that Azure DevOps team publishes as **Microsoft** or **Microsoft DevLabs** publisher.

## Dev Setup

### Prerequisites

In order to build and package extensions you will need to install some dependencies first.

- Ensure you have installed Node.js
- Run `npm -g install gulp-cli`
- Run `npm install -g tfx-cli`
- Run `npm install -g vsts-npm-auth`
- Run `vsts-npm-auth -config .npmrc` to setup authentication for npm (might be needed if you need to install packages for certain tasks within an extension))
   - Sometimes `-force` parameter needs to be used

### How to Build

. From the root folder of the repository run the following commands:

- `npm install` will install all the node modules required to run gulp to package, build etc.
- `gulp build`  will copy each task to "_build" folder, and install it's dependencies locally (wrt to the task) and copies the common modules required to run the task.
  - `gulp build` regenerates each task's `task.loc.json` and English `Strings/resources.resjson/en-US/resources.resjson` from `task.json`; review and check in those generated source changes. The PR validation pipeline fails if `npm ci` and `gulp build` leave uncommitted changes.
  - `gulp build` also runs `gulp tscBuildTasks` to execute task-specific TypeScript validation (`tsc -p`) for selected task folders.
  - The list of task folders included in this validation is configured in `externals.json` under `tsc-build-check`.
  - Run `gulp tscBuildTasks` directly if you want to validate only the task-specific TypeScript checks without running the full build.
  - Use `--syncVersions` to automatically bump the `version` field in `vss-extension.json` so it is higher than what is currently published on the Marketplace. This avoids pipeline failures caused by version conflicts.
    - Single extension: `gulp build --syncVersions <ExtensionName>`. For example `gulp build --syncVersions Ansible`
    - Multiple extensions (comma-separated): `gulp build --syncVersions <ExtensionName1>,<ExtensionName2>`. For example `gulp build --syncVersions Ansible,IISWebAppDeploy`
    - All publishable extensions: `gulp build --syncVersions all`
  - Ensure you run the command with sufficient permissions (e.g. open PowerShell as Administrator), as Azure CLI may need access to protected directories.
  - You may be prompted to log in to Azure (`az login`) because `--syncVersions` requires an access token to query the Marketplace API. The login prompt will open automatically in the browser if your session has expired.
- `gulp test` will run all pester or mocha tests written for each task, in the Tests folder.
- CI builds and tests run on Node.js 24. Use Node.js 24 locally (the root package requires Node.js 20.19.x or newer in the 20.x series, or Node.js >=22.12, and npm >=10.8.2).
- `npm run test:brace-expansion` checks the installed source dependencies against their lockfiles and exercises normal brace expansion plus nested-brace and comma-parser stack-exhaustion regressions. Run it after installing dependencies in all task and ArtifactEngine package folders.
- After `gulp build`, run `npm run test:brace-expansion -- --build` to check the corresponding dependencies in the extension build output.
- `npm run test:handlebars` checks that the installed ArtifactEngine and artifact download task dependencies use Handlebars 4.7.10 or newer and exercises prototype-constructor lookup regressions plus normal template rendering.
- After `gulp build`, run `npm run test:handlebars -- --build` to check the corresponding dependencies in the extension build output.
- After installing dependencies in all package folders, run `npm run test:cross-spawn` to verify dependency versions and Windows argument forwarding. After `gulp build`, use `node scripts/test-cross-spawn.js --build` to check the extension build output.

### Linting

- `npm run lint` runs Oxlint on JavaScript and TypeScript files in `Extensions/` and the root build scripts (`gulpfile.js`, `package.js`, and `package-utils.js`).
- `npm run lint:fix` applies safe automatic fixes to the same files. Review the changes before committing.
- To lint a single extension, run `npx --no-install oxlint Extensions/Ansible` (replace `Ansible` with the extension folder).
- To lint all supported source files in the repository, run `npx --no-install oxlint .`.
- `.oxlintrc.json` preserves the supported rules from the previous ESLint configuration, including TypeScript and import checks. Dependencies, generated output, declaration files, `.gdn/`, and `definitions/` are excluded.
- Oxlint is the only development linter. The migration intentionally drops unsupported ESLint rules: `brace-style`, `import/no-extraneous-dependencies`, `import/order`, `no-dupe-args`, `no-extra-semi`, `no-mixed-spaces-and-tabs`, `no-new-symbol`, and `no-octal`. Some syntax checks are handled by the parser, and supported rule implementations can also produce different diagnostics.
- Use `// oxlint-disable-next-line <plugin>/<rule>` for a necessary inline suppression, with an explanation of why it is needed.
- CI linting remains non-blocking while existing violations are addressed. The separate 1ES SDL ESLint security scan remains enabled; it is not the development lint command.

### How to package extensions

You'll have to run `gulp build` and `gulp test` before you start packaging.

- `gulp package` will package all the extensions and stores them in "_package" folder.
- `gulp package --publisher=<publisher_name>` will package all the extensions under a new publisher name that you specify in "_package" folder.
- `gulp package --extension=<extension_name>` will package the single extension you mention, and stores it in "_package" folder.

## Contribution guideline

While updating an extension or its tasks it is important to ensure that:

1. The appropriate version number is updated

    - When an extension's `vss-extension.json` version changes, align the Minor and Patch in every task's `task.json`, preserve each task's Major, and run `gulp build` to regenerate the localized manifests.
    - **If a shared/common file is changed, update the version number for ALL publishable extensions.** Shared infrastructure files can introduce regressions across all extensions, so a version bump ensures each extension is re-validated and re-published. Shared files include:
      - `Extensions/Common/`, `Extensions/ArtifactEngine/`, `Extensions/ArtifactEngineV2/`
      - Root config files: `package.json`, `package-lock.json`, `gulpfile.js`, `tsconfig.json`, `common.json`, `externals.json`, `package.js`, `package-utils.js`, `base.tsconfig.json`, `.oxlintrc.json`
      - Directories: `definitions/`, `TaskModules/`, `scripts/`, `.pipelines/`, `ci/`
      - Note: Documentation files (`.md`, `.txt`) and images (`.png`, `.jpg`, `.gif`) in these paths are excluded from this rule.
    - Versions have three parts (major, minor, patch). Before syncing, set the minor to the current Azure DevOps sprint. After `npm ci`, run `node -p "require('azure-pipelines-task-lib/task').getSprint().sprint"` from the repository root to get the sprint number. Start the patch at 0 for an initial version and reset it to 0 when moving to a new sprint. Do not reset the patch if the minor stays the same. Use the sync command above to check published versions and bump the patch if needed.

2. The changed extension is published to [Marketplace](https://marketplace.visualstudio.com/azuredevops/).
   It is not enough to only merge change to `master` branch, without properly testing the current version and publishing it to all customers.

3. Delete your branch after pull request is merged.

## Updating Feed

Feed with various nugets to consume resides at [this location](https://1essharedassets.visualstudio.com/1esPkgs/_packaging?_a=feed&feed=vsts_rm_extensions)

Feed can be updated/republished by executing [this build definition](https://dev.azure.com/mseng/AzureDevOps/_build?definitionId=6226&_a=summary)