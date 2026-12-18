import events = require('events');
import realFs = require('fs');

import tmrm = require('azure-pipelines-task-lib/mock-run');

export const CONNECTION_ID = 'bitbucket-connection-id';
export const REPOSITORY_ID = 'workspace/repo';
export const BRANCH_MAIN = 'refs/heads/main';
export const BRANCH_DEVELOP = 'develop';
export const COMMIT_ID = '1234567890abcdef1234567890abcdef12345678';
export const DOWNLOAD_PATH = '.';
export const TOKEN_EMAIL = 'token-user@example.com';
export const TOKEN_VALUE = 'bb-token';
export const USERNAME = 'bb-user';
export const PASSWORD = 'bb-pass';
export const OAUTH2_TOKEN = 'bb-oauth2-access-token';
export const SOURCE_TASK_PATH = 'Extensions/BitBucket/Src/Tasks/DownloadArtifactsBitbucket/downloadBitbucket.js';

export interface ScenarioOptions {
    scheme?: 'Token' | 'UsernamePassword' | 'OAuth' | 'OAuth2' | 'Unsupported';
    authParameters?: { [key: string]: string };
    authObjectRaw?: string;
    apiResponseText?: string;
    cloneFails?: boolean;
    checkoutFailsAt?: number;
    cleanupFixture?: boolean;
    cleanupThrows?: boolean;
    /** Output chunks the source control wrapper emits during clone. */
    outputChunks?: Array<{ event: 'stdout' | 'stderr'; text: string }>;
}

export function setRequiredInputs(tr: tmrm.TaskMockRunner, overrides?: { [key: string]: string | undefined }): void {
    const inputMap: { [key: string]: string | undefined } = {
        connection: CONNECTION_ID,
        definition: REPOSITORY_ID,
        branch: BRANCH_MAIN,
        version: COMMIT_ID,
        downloadPath: DOWNLOAD_PATH
    };

    if (overrides) {
        for (const key of Object.keys(overrides)) {
            inputMap[key] = overrides[key];
        }
    }

    Object.keys(inputMap).forEach(function (name) {
        const value = inputMap[name];
        if (value !== undefined) {
            tr.setInput(name, value);
        }
    });
}

export function setEndpointAuth(options?: ScenarioOptions): void {
    const scenario = options || {};
    const scheme = scenario.scheme || 'Token';
    const endpoint = CONNECTION_ID;
    const parameters = scenario.authParameters;

    if (scenario.authObjectRaw !== undefined) {
        process.env['ENDPOINT_AUTH_' + endpoint] = scenario.authObjectRaw;
        return;
    }

    if (scheme === 'Token') {
        process.env['ENDPOINT_AUTH_' + endpoint] = JSON.stringify({
            scheme: 'Token',
            parameters: parameters || {
                apitoken: TOKEN_VALUE,
                email: TOKEN_EMAIL
            }
        });
        process.env['ENDPOINT_AUTH_SCHEME_' + endpoint] = 'Token';
        process.env['ENDPOINT_AUTH_PARAMETER_' + endpoint + '_APITOKEN'] = TOKEN_VALUE;
        process.env['ENDPOINT_AUTH_PARAMETER_' + endpoint + '_EMAIL'] = TOKEN_EMAIL;
        return;
    }

    if (scheme === 'UsernamePassword') {
        process.env['ENDPOINT_AUTH_' + endpoint] = JSON.stringify({
            scheme: 'UsernamePassword',
            parameters: parameters || {
                username: USERNAME,
                password: PASSWORD
            }
        });
        process.env['ENDPOINT_AUTH_SCHEME_' + endpoint] = 'UsernamePassword';
        process.env['ENDPOINT_AUTH_PARAMETER_' + endpoint + '_USERNAME'] = USERNAME;
        process.env['ENDPOINT_AUTH_PARAMETER_' + endpoint + '_PASSWORD'] = PASSWORD;
        return;
    }

    if (scheme === 'OAuth' || scheme === 'OAuth2') {
        const token = (parameters && parameters['AccessToken']) || OAUTH2_TOKEN;
        process.env['ENDPOINT_AUTH_' + endpoint] = JSON.stringify({
            scheme: scheme,
            parameters: parameters || {
                AccessToken: token
            }
        });
        process.env['ENDPOINT_AUTH_SCHEME_' + endpoint] = scheme;
        process.env['ENDPOINT_AUTH_PARAMETER_' + endpoint + '_ACCESSTOKEN'] = token;
        return;
    }

    process.env['ENDPOINT_AUTH_' + endpoint] = JSON.stringify({
        scheme: 'Bearer',
        parameters: {}
    });
    process.env['ENDPOINT_AUTH_SCHEME_' + endpoint] = 'Bearer';
}

export function registerAllMocks(tr: tmrm.TaskMockRunner, options?: ScenarioOptions): void {
    const scenario = options || {};
    registerFsMock(tr, scenario.cleanupFixture === true, scenario.cleanupThrows === true);
    registerHttpsMock(tr, scenario.apiResponseText);
    registerSourceControlWrapperMock(tr, scenario);
}

export function clearEndpointAuth(): void {
    const endpoint = CONNECTION_ID;
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_' + endpoint);
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_SCHEME_' + endpoint);
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_PARAMETER_' + endpoint + '_APITOKEN');
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_PARAMETER_' + endpoint + '_EMAIL');
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_PARAMETER_' + endpoint + '_USERNAME');
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_PARAMETER_' + endpoint + '_PASSWORD');
    Reflect.deleteProperty(process.env, 'ENDPOINT_AUTH_PARAMETER_' + endpoint + '_ACCESSTOKEN');
}

function registerFsMock(tr: tmrm.TaskMockRunner, cleanupFixture: boolean, cleanupThrows: boolean): void {
    const mockFs: { [key: string]: unknown } = Object.assign({}, realFs);

    function normalizePath(p: string): string {
        return (p || '').replace(/\\/g, '/').replace(/^\.\//, '');
    }

    if (!cleanupFixture) {
        mockFs['existsSync'] = function () {
            return false;
        };
        tr.registerMock('fs', mockFs);
        return;
    }

    if (cleanupThrows) {
        mockFs['existsSync'] = function () {
            return true;
        };
        mockFs['lstatSync'] = function () {
            throw new Error('Simulated cleanup failure');
        };
        tr.registerMock('fs', mockFs);
        return;
    }

    mockFs['existsSync'] = function () {
        return true;
    };

    mockFs['lstatSync'] = function (targetPath: string) {
        const p = normalizePath(targetPath);
        const isDirectory = p === '' || p === '.' || p === 'sub';
        return {
            isDirectory: function () {
                return isDirectory;
            }
        };
    };

    mockFs['readdirSync'] = function (targetPath: string) {
        const p = normalizePath(targetPath);
        if (p === '' || p === '.') {
            return ['a.txt', 'sub'];
        }
        if (p === 'sub') {
            return ['b.txt'];
        }
        return [];
    };

    mockFs['unlinkSync'] = function (targetPath: string) {
        console.log('[mock-fs] unlink ' + normalizePath(targetPath));
    };

    mockFs['rmdirSync'] = function (targetPath: string) {
        const p = normalizePath(targetPath);
        console.log('[mock-fs] rmdir ' + (p || '.'));
    };

    tr.registerMock('fs', mockFs);
}

function registerHttpsMock(tr: tmrm.TaskMockRunner, apiResponseText?: string): void {
    tr.registerMock('https', {
        request: function (options: { [key: string]: string | object }, callback: (response: events.EventEmitter & { statusCode: number; statusMessage: string }) => void) {
            let authUser = '';

            // Check for Authorization header (new method)
            const headers = options.headers as { [key: string]: string } | undefined;
            if (headers && headers['Authorization']) {
                const authHeader = headers['Authorization'];
                if (authHeader.startsWith('Basic ')) {
                    // Decode base64 to get username:password
                    const encoded = authHeader.substring(6);
                    const decoded = Buffer.from(encoded, 'base64').toString('utf-8');
                    authUser = decoded.indexOf(':') >= 0 ? decoded.split(':')[0] : decoded;
                } else if (authHeader.startsWith('Bearer ')) {
                    // For Bearer tokens, use the token as the auth indicator
                    authUser = '[oauth2-bearer]';
                }
            } else {
                // Fallback to old options.auth method
                const auth = (options.auth as string) || '';
                authUser = auth.indexOf(':') >= 0 ? auth.split(':')[0] : auth;
            }

            console.log('[mock-https] request ' + options.path + ' authUser=' + authUser);

            const response = Object.assign(new events.EventEmitter(), {
                statusCode: 200,
                statusMessage: 'OK'
            });
            callback(response);

            return {
                on: function (): unknown {
                    return this;
                },
                end: function () {
                    const responseBody = apiResponseText !== undefined
                        ? apiResponseText
                        : JSON.stringify({
                            scm: 'git',
                            links: {
                                clone: [
                                    { href: 'https://bitbucket.org/org/repo.git' }
                                ]
                            }
                        });

                    process.nextTick(function () {
                        response.emit('data', responseBody);
                        response.emit('end');
                    });
                }
            };
        }
    });
}

function registerSourceControlWrapperMock(tr: tmrm.TaskMockRunner, options: ScenarioOptions): void {
    let checkoutCall = 0;

    function sanitizeRepoUrl(repo: string): string {
        return repo.replace(/:\/\/[^@]+@/, '://***@');
    }

    class MockSourceControlWrapper extends events.EventEmitter {
        public username: string;
        public password: string;

        constructor(toolType: string) {
            super();
            this.username = '';
            this.password = '';
            console.log('[mock-scw] ctor tool=' + toolType);
        }

        public clone(repository: string, _progress: boolean, folder: string): Promise<number> {
            console.log('[mock-scw] clone ' + sanitizeRepoUrl(repository) + ' ' + folder);
            console.log('[mock-scw] auth user=' + this.username + ' passSet=' + (!!this.password));
            for (const chunk of options.outputChunks || []) {
                this.emit(chunk.event, Buffer.from(chunk.text));
            }
            if (options.cloneFails) {
                return Promise.reject(new Error('Simulated clone failure'));
            }
            return Promise.resolve(0);
        }

        public checkout(ref: string): Promise<number> {
            checkoutCall++;
            console.log('[mock-scw] checkout ' + ref);
            if (options.checkoutFailsAt && checkoutCall === options.checkoutFailsAt) {
                return Promise.reject(new Error('Simulated checkout failure'));
            }
            return Promise.resolve(0);
        }
    }

    tr.registerMock('./sourcecontrolwrapper.js', {
        SourceControlWrapper: MockSourceControlWrapper
    });
}
