const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const packageRoots = [
    '.',
    'Extensions/Ansible/Src/Tasks/Ansible',
    'Extensions/ArtifactEngine',
    'Extensions/ArtifactEngineV2',
    'Extensions/BitBucket/Src/Tasks/DownloadArtifactsBitbucket',
    'Extensions/ExternalTfs/Src/Tasks/DownloadArtifactsTfsGit',
    'Extensions/ExternalTfs/Src/Tasks/DownloadExternalBuildArtifacts',
    'Extensions/TeamCity/Src/Tasks/DownloadTeamCityArtifacts'
];

function probe(packagePath) {
    const spawn = require(packagePath);
    const args = ['', 'two words', 'quote"inside', 'amp&pipe|less<greater>',
        '%CROSS_SPAWN_PROBE%', '!CROSS_SPAWN_PROBE!', 'trailing\\'];
    const direct = spawn.sync(process.execPath, ['-e',
        'process.stdout.write(JSON.stringify(process.argv.slice(1)))', '--', ...args],
    { encoding: 'utf8', timeout: 10000 });
    assert.ifError(direct.error);
    assert.equal(direct.status, 0, direct.stderr);
    assert.deepEqual(JSON.parse(direct.stdout), args);

    if (process.platform !== 'win32') return;
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cross-spawn-check-'));
    try {
        const script = path.join(temp, 'arguments.js');
        fs.writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
        const env = { ...process.env, CROSS_SPAWN_PROBE: 'expanded', 'CROSS_SPAWN_PROBE^': 'expanded' };
        for (const extension of ['cmd', 'bat']) {
            const batch = path.join(temp, `forward.${extension}`);
            fs.writeFileSync(batch, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
            for (const command of [batch, `"${batch}"`]) {
                const result = spawn.sync(command, args, { env, encoding: 'utf8', timeout: 10000 });
                assert.ifError(result.error);
                assert.equal(result.status, 0, `${command}: ${result.stderr}`);
                assert.deepEqual(JSON.parse(result.stdout), args, command);
            }
            for (const command of [batch, `${batch}.`, `${batch} `, `"${batch}"`]) {
                for (const newline of ['\r', '\n']) {
                    assert.throws(() => spawn.sync(command, [`before${newline}after`]), TypeError);
                }
            }
        }
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
}

function validate(directory) {
    const lock = JSON.parse(fs.readFileSync(path.join(directory, 'package-lock.json'), 'utf8'));
    const expected = new Set();
    for (const [relativePath, entry] of Object.entries(lock.packages)) {
        if (!relativePath.endsWith('node_modules/cross-spawn')) continue;
        const [major, minor, patch] = entry.version.split('.').map(Number);
        assert.ok((major === 7 && minor >= 1) ||
            (major === 6 && (minor > 0 || patch >= 7)),
        `Vulnerable or unreviewed cross-spawn version: ${relativePath}@${entry.version}`);
        const packagePath = path.resolve(directory, relativePath);
        const installed = JSON.parse(fs.readFileSync(path.join(packagePath, 'package.json'), 'utf8'));
        assert.equal(installed.version, entry.version, `Installed version differs from lock: ${packagePath}`);
        expected.add(packagePath);
        probe(packagePath);
        console.log(`PASS ${path.relative(repoRoot, packagePath)}@${entry.version}`);
    }

    function inspectModules(modules) {
        for (const entry of fs.readdirSync(modules, { withFileTypes: true })) {
            if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
            const packagePath = path.join(modules, entry.name);
            if (entry.name.startsWith('@')) {
                inspectModules(packagePath);
                continue;
            }
            if (entry.name === 'cross-spawn') {
                assert.ok(expected.has(packagePath), `Untracked cross-spawn installation: ${packagePath}`);
            }
            const nested = path.join(packagePath, 'node_modules');
            if (fs.existsSync(nested)) inspectModules(nested);
        }
    }
    inspectModules(path.join(directory, 'node_modules'));
    console.log(`Checked ${path.relative(repoRoot, directory) || '.'}: ${expected.size} cross-spawn installation(s).`);
}

assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--build'),
    'Usage: node scripts/test-cross-spawn.js [--build]');
const build = process.argv[2] === '--build';
for (const root of packageRoots) {
    if (build && root === '.') continue;
    validate(path.resolve(build ? path.join(repoRoot, '_build') : repoRoot, root));
}
