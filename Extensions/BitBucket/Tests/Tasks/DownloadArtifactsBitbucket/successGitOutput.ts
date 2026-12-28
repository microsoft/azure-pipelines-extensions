import { createRequire } from 'module';
import path = require('path');

import tmrm = require('azure-pipelines-task-lib/mock-run');

import { registerAllMocks, setEndpointAuth, setRequiredInputs, SOURCE_TASK_PATH } from './mockHelpers';

const taskPath = path.join(process.cwd(), SOURCE_TASK_PATH);
const tr: tmrm.TaskMockRunner = new tmrm.TaskMockRunner(taskPath);

setRequiredInputs(tr, { branch: 'refs/heads/main' });
setEndpointAuth({ scheme: 'Token' });

const command = '##vso[task.setvariable variable=OUTPUT_TEST]external-data-sentinel';
const outputChunks: Array<{ event: 'stdout' | 'stderr'; text: string }> = [
    { event: 'stdout', text: 'HEAD is now at 1234567 ' + command },
    { event: 'stdout', text: 'ordinary stdout\r' + command + '\n' + command },
    { event: 'stderr', text: 'ordinary stderr ' + command },
    { event: 'stderr', text: 'uppercase ' + command.replace('vso', 'VSO') },
    { event: 'stdout', text: 'format ##[warning]message' }
];
for (let i = 1; i < '##vso['.length; i++) {
    outputChunks.push({ event: 'stderr', text: command.slice(0, i) });
    outputChunks.push({ event: 'stderr', text: command.slice(i) });
}
registerAllMocks(tr, { outputChunks });
// Exercise the task's dependency rather than the older repository-level task-lib mock.
const taskRequire = createRequire(taskPath);
tr.registerMockExport('writeExternalOutput', taskRequire('azure-pipelines-task-lib/externaloutput').writeExternalOutput);

tr.run();
