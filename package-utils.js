// this code is partitially copied from vsts-task repo

const fs = require('fs');
const os = require('os');
const path = require('path');
const shell = require('shelljs');
const ncp = require('child_process');

//------------------------------------------------------------------------------
// shell functions
//------------------------------------------------------------------------------
var rp = function (relPath) {
    return path.join(shell.pwd() + '', relPath);
}
exports.rp = rp;

var shellAssert = function () {
    var errMsg = shell.error();
    if (errMsg) {
        throw new Error(errMsg);
    }
}

var cd = function (dir) {
    shell.cd(dir);
    shellAssert();
}
exports.cd = cd;

var test = function (options, p) {
    var result = shell.test(options, p);
    shellAssert();
    return result;
}
exports.test = test;

var run = function (cl, inheritStreams, noHeader) {
    if (!noHeader) {
        console.log();
        console.log('> ' + cl);
    }

    var options = {
        stdio: inheritStreams ? 'inherit' : 'pipe'
    };
    var rc = 0;
    var output;
    try {
        output = ncp.execSync(cl, options);
    }
    catch (err) {
        if (!inheritStreams) {
            console.error(err.output ? err.output.toString() : err.message);
        }

        process.exit(1);
    }

    return (output || '').toString().trim();
}
exports.run = run;

function writeJsonFile(filePath, value) {
    const contents = JSON.stringify(value, null, 2).replace(/\n/g, os.EOL);
    if (fs.existsSync(filePath) && fs.readFileSync(filePath, 'utf8') === contents) {
        return false;
    }

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
    return true;
}

const localizedTaskProperties = ['friendlyName', 'helpMarkDown', 'description', 'instanceNameFormat', 'releaseNotes'];

function createTaskLocJson(taskPath) {
    const taskLoc = JSON.parse(fs.readFileSync(path.join(taskPath, 'task.json'), 'utf8'));
    for (const property of localizedTaskProperties) {
        if (Object.hasOwn(taskLoc, property)) {
            taskLoc[property] = `ms-resource:loc.${property}`;
        }
    }

    if (taskLoc.groups) {
        taskLoc.groups.forEach((group) => {
            if (group.name && Object.hasOwn(group, 'displayName')) {
                group.displayName = `ms-resource:loc.group.displayName.${group.name}`;
            }
        });
    }

    if (taskLoc.inputs) {
        taskLoc.inputs.forEach((input) => {
            if (!input.name) {
                return;
            }
            if (Object.hasOwn(input, 'label')) {
                input.label = `ms-resource:loc.input.label.${input.name}`;
            }
            if (input.helpMarkDown) {
                input.helpMarkDown = `ms-resource:loc.input.help.${input.name}`;
            }
        });
    }

    if (taskLoc.messages) {
        Object.keys(taskLoc.messages).forEach((key) => {
            taskLoc.messages[key] = `ms-resource:loc.messages.${key}`;
        });
    }

    return writeJsonFile(path.join(taskPath, 'task.loc.json'), taskLoc);
}
exports.createTaskLocJson = createTaskLocJson;

function createResjson(task, taskPath) {
    const resources = {};
    for (const property of localizedTaskProperties) {
        if (Object.hasOwn(task, property)) {
            resources[`loc.${property}`] = task[property];
        }
    }

    if (task.groups) {
        task.groups.forEach((group) => {
            if (group.name && Object.hasOwn(group, 'displayName')) {
                resources[`loc.group.displayName.${group.name}`] = group.displayName;
            }
        });
    }

    if (task.inputs) {
        task.inputs.forEach((input) => {
            if (!input.name) {
                return;
            }
            if (Object.hasOwn(input, 'label')) {
                resources[`loc.input.label.${input.name}`] = input.label;
            }
            if (input.helpMarkDown) {
                resources[`loc.input.help.${input.name}`] = input.helpMarkDown;
            }
        });
    }

    if (task.messages) {
        Object.keys(task.messages).forEach((key) => {
            resources[`loc.messages.${key}`] = task.messages[key];
        });
    }

    const resjsonPath = path.join(taskPath, 'Strings', 'resources.resjson', 'en-US', 'resources.resjson');
    return writeJsonFile(resjsonPath, resources);
}
exports.createResjson = createResjson;
