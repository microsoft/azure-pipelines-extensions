const fs = require('fs');
const https = require('https');
const path = require('path');
const url = require('url');

const tl = require('azure-pipelines-task-lib/task');

const scw = require('./sourcecontrolwrapper.js');

/**
 * @typedef {Object} EndpointDetails
 * @property {string} [Username] - The username for the endpoint.
 * @property {string} [Password] - The password for the endpoint (if using username/password authentication).
 * @property {string | null} [Token] - The token for the endpoint (if using token authentication).
 * @property {string | null} [OAuthToken] - The OAuth2 access token for the endpoint (if using OAuth2 authentication).
 */

/**
 * @typedef {Object} IBitbucketResponseLinksHref
 * @property {string} href - The URL of the link.
 */

/**
 * @typedef {Object} IBitbucketResponseLinks
 * @property {IBitbucketResponseLinksHref[]} clone - An array of clone links for the repository.
 */

/**
 * @typedef {Object} IBitbucketResponse
 * @property {string} scm - The source control management type (e.g., "git").
 * @property {IBitbucketResponseLinks} links - The links object containing repository links.
 */

const BITBUCKET_API_TOKEN_AUTH_USERNAME = 'x-bitbucket-api-token-auth';
const BITBUCKET_OAUTH2_AUTH_USERNAME = 'x-token-auth';

const repositoryId = tl.getInputRequired('definition');
const branch = tl.getInputRequired('branch');
const commitId = tl.getInputRequired('version');
const downloadPath = tl.getInputRequired('downloadPath');
const bitbucketEndpoint = getEndpointDetails('connection');

try {
    removePathRecursive(downloadPath);
} catch (error) {
    tl.setResult(tl.TaskResult.Failed, error.message || error);
    process.exit(1);
}

/** @type {Object.<string, string>} */
const headers = {};

// Set authentication based on the endpoint type
if (bitbucketEndpoint.OAuthToken) {
    // For OAuth2, use Bearer token in Authorization header
    headers['Authorization'] = 'Bearer ' + bitbucketEndpoint.OAuthToken;
    tl.debug('Using OAuth2 Bearer token authentication for Bitbucket API');
} else if (bitbucketEndpoint.Token) {
    // For Token (App Password), use basic auth
    headers['Authorization'] = 'Basic ' + Buffer.from(bitbucketEndpoint.Username + ':' + bitbucketEndpoint.Token).toString('base64');
    tl.debug('Using token authentication for Bitbucket API');
} else if (bitbucketEndpoint.Username && bitbucketEndpoint.Password) {
    // For Username/Password, use basic auth
    headers['Authorization'] = 'Basic ' + Buffer.from(bitbucketEndpoint.Username + ':' + bitbucketEndpoint.Password).toString('base64');
    tl.debug('Using username/password authentication for Bitbucket API');
}

const options = {
    host: 'api.bitbucket.org',
    method: 'GET',
    path: '/2.0/repositories/' + repositoryId,
    headers: headers
};

https.request(options, function (rs) {
    tl.debug(`HTTP status: ${rs.statusCode} ${rs.statusMessage}`);
    if (bitbucketEndpoint.OAuthToken) {
        tl.debug('Authorization header was set for OAuth2');
    }
    /** @type {IBitbucketResponse} */
    let result;
    let response = '';
    rs.on('data', function (data) {
        tl.debug('repository details:' + data)
        response += data
    });
    rs.on('end', function () {
        const statusCode = rs.statusCode || 0;
        if (statusCode < 200 || statusCode >= 300) {
            tl.setResult(tl.TaskResult.Failed, 'Failed to get repository details from Bitbucket. HTTP status: ' + statusCode + ' ' + rs.statusMessage + '. Response: ' + response);
            process.exit(1);
        }

        try {
            result = JSON.parse(response);
        } catch (error) {
            tl.setResult(tl.TaskResult.Failed, 'Failed to parse Bitbucket API response as JSON. Response: ' + response);
            process.exit(1);
        }

        tl.debug('result:' + JSON.stringify(result));
        const sch = new scw.SourceControlWrapper(result.scm);

        /** @type {import('azure-pipelines-task-lib/task').ExternalOutputOptions} */
        const outputOptions = {
            source: 'childProcess',
            vsoCommandMode: tl.getPipelineFeature('EnableVsoCommandBlockingExtensions')
                ? 'blockAndTelemetry'
                : 'telemetryOnly'
        };
        // Preserve the per-chunk newline so command markers cannot span separate writes.
        /** @param {Buffer | string} data */
        const logSourceControlOutput = data => tl.writeExternalOutput(data.toString() + '\n', outputOptions);
        sch.on('stdout', logSourceControlOutput);
        sch.on('stderr', logSourceControlOutput);

        let remoteUrl = "";

        if (result.links.clone[0]) {
            remoteUrl = result.links.clone[0].href;
        }

        if (!remoteUrl) {
            tl.setResult(tl.TaskResult.Failed, 'Failed to resolve the repository clone URL from the Bitbucket API response.');
            process.exit(1);
        }

        tl.debug('Remote Url:' + remoteUrl);

        // encodes projects and repo names with spaces
        const repoUrl = url.parse(remoteUrl);
        if (bitbucketEndpoint.OAuthToken) {
            // For OAuth2 authentication, use the access token with the OAuth2 username
            repoUrl.auth = BITBUCKET_OAUTH2_AUTH_USERNAME + ':' + bitbucketEndpoint.OAuthToken;
        } else if (bitbucketEndpoint.Token) {
            // For token authentication, use the token as password with API token auth username
            repoUrl.auth = BITBUCKET_API_TOKEN_AUTH_USERNAME + ':' + bitbucketEndpoint.Token;
        } else if (bitbucketEndpoint.Username && bitbucketEndpoint.Password) {
            repoUrl.auth = bitbucketEndpoint.Username + ':' + bitbucketEndpoint.Password;
        }

        /**
         * @type {string | undefined} - If branch, we want to clone remote branch name to avoid tracking etc.. ('/refs/remotes/...')
         */
        let ref;
        const brPre = 'refs/heads/';

        if (branch.startsWith(brPre)) {
            ref = 'refs/remotes/origin/' + branch.substr(brPre.length, branch.length - brPre.length);
        } else {
            ref = branch;
        }

        const options = {
            creds: true,
            debugOutput: false
        };
        if (bitbucketEndpoint.OAuthToken) {
            sch.username = BITBUCKET_OAUTH2_AUTH_USERNAME;
            sch.password = bitbucketEndpoint.OAuthToken;
        } else if (bitbucketEndpoint.Token) {
            sch.username = BITBUCKET_API_TOKEN_AUTH_USERNAME;
            sch.password = bitbucketEndpoint.Token;
        } else {
            sch.username = bitbucketEndpoint.Username;
            sch.password = bitbucketEndpoint.Password;
        }

        Promise.resolve()
            .then(function () {
                return sch.clone(url.format(repoUrl), false, downloadPath, options);
            })
            .then(function () {
                process.chdir(downloadPath);
                return sch.checkout(ref || '', options);
            })
            .then(function () {
                return sch.checkout(commitId);
            })
            .catch(function (error) {
                tl.setResult(tl.TaskResult.Failed, error.message || error);
                process.exit(1);
            });
    });
}).end();

/**
 * @todo Replace this method to the native fs.rmSync() method when we drop support of Node@6.
 * Removes a file or directory recursively.
 * @param {string} targetPath - The path to the file or directory to remove.
 * @returns {void}
 */
function removePathRecursive(targetPath) {
    if (!targetPath || !fs.existsSync(targetPath)) {
        return;
    }

    const stat = fs.lstatSync(targetPath);
    if (!stat.isDirectory()) {
        fs.unlinkSync(targetPath);
        return;
    }

    fs.readdirSync(targetPath).forEach(function (entry) {
        removePathRecursive(path.join(targetPath, entry));
    });

    fs.rmdirSync(targetPath);
}

/**
 * Gets the endpoint details for the given input field name.
 * @param {string} inputFieldName - The name of the input field to get the endpoint details for.
 * @returns {EndpointDetails} An object containing the endpoint details, including the username and either the password or token.
 */
function getEndpointDetails(inputFieldName) {
    const bitbucketEndpoint = tl.getInputRequired(inputFieldName);
    const auth = tl.getEndpointAuthorization(bitbucketEndpoint, false);
    if (!auth || !auth.scheme) {
        throw new Error('Failed to get authorization details for service connection ' + bitbucketEndpoint + '.');
    }

    const scheme = auth.scheme.toLowerCase().trim();

    // Feature flag: retire username/password authentication scheme
    const retireUsernamePswdFF = tl.getVariable('retireusernamepswd');
    const isRetireUsernamePswdEnabled = retireUsernamePswdFF && retireUsernamePswdFF.toLowerCase() === 'true';

    if (scheme === 'oauth' || scheme === 'oauth2') {
        // Azure DevOps Bitbucket OAuth connections use scheme "OAuth" (EndpointAuthorizationSchemes.OAuth).
        // "oauth2" is accepted as a fallback for any custom service connections that may use that label.
        const accessToken = getAuthParameter(bitbucketEndpoint, 'AccessToken')
            || getAuthParameter(bitbucketEndpoint, 'token')
            || getAuthParameter(bitbucketEndpoint, 'access_token');

        if (!accessToken) {
            const auth = tl.getEndpointAuthorization(bitbucketEndpoint, false);
            const availableParams = auth && auth.parameters ? Object.getOwnPropertyNames(auth.parameters).join(', ') : '(none)';
            tl.debug('Available OAuth parameter names: ' + availableParams);
            throw new Error('The endpoint ' + bitbucketEndpoint + ' does not have a token parameter for OAuth authentication.');
        }

        tl.debug('Using OAuth authentication');
        tl.debug('OAuth Token length: ' + (accessToken ? accessToken.length : 0));

        try {
            tl.setSecret(accessToken);
        } catch (e) {
            tl.warning('Failed to mask OAuth token for log redaction.');
        }

        return {
            'OAuthToken': accessToken
        };
    } else if (scheme === 'token') {
        const token = getAuthParameter(bitbucketEndpoint, 'apitoken');

        if (!token) {
            throw new Error('The endpoint ' + bitbucketEndpoint + ' does not have an API token parameter.');
        }

        const username = getAuthParameter(bitbucketEndpoint, 'email') || '';
        tl.debug('Using token authentication');

        try {
            tl.setSecret(token);
        } catch (e) {
            tl.warning('Failed to mask API token for log redaction.');
        }

        return {
            'Token': token,
            'Username': username
        };
    } else {
        if (isRetireUsernamePswdEnabled) {
            throw new Error(
                'The username/password authentication scheme is no longer supported. ' +
                'Please update your service connection to use OAuth2 or token authentication.'
            );
        }

        const hostUsername = getAuthParameter(bitbucketEndpoint, 'username');
        const hostPassword = getAuthParameter(bitbucketEndpoint, 'password');

        if (hostUsername === undefined || hostPassword === undefined) {
            throw new Error('The endpoint ' + bitbucketEndpoint + ' does not have the required username and password parameters.');
        }

        try {
            tl.setSecret(hostPassword);
        } catch (e) {
            tl.warning('Failed to mask password for log redaction.');
        }

        tl.debug('hostUsername: ' + hostUsername);

        return {
            'Username': hostUsername,
            'Password': hostPassword
        };
    }
}

/**
 * Gets the value of the specified authorization parameter from the given endpoint.
 * @param {string} endpoint - The endpoint from which to retrieve the authorization parameter.
 * @param {string} paramName - The name of the authorization parameter to retrieve.
 * @returns {string|undefined} The value of the authorization parameter, or undefined if not found.
 */
function getAuthParameter(endpoint, paramName) {
    const auth = tl.getEndpointAuthorization(endpoint, false);

    if (!auth || !auth.parameters) {
        throw new Error('The endpoint ' + endpoint + ' does not have any authorization parameters.');
    }

    if (auth.scheme === undefined) {
        throw new Error('The endpoint ' + endpoint + ' does not have an authorization scheme defined.');
    }

    const scheme = auth.scheme.toLowerCase().trim();

    if (scheme !== 'usernamepassword' && scheme !== 'token' && scheme !== 'oauth2' && scheme !== 'oauth') {
        throw new Error('The authorization scheme ' + auth.scheme + ' is not supported for a bitbucket endpoint. Please use "oauth2", "token", or "usernamepassword".');
    }

    const keyName = Object.getOwnPropertyNames(auth['parameters']).find(function (x) {
 return x.toLowerCase() === paramName.toLowerCase(); 
});
    return keyName ? auth['parameters'][keyName] : undefined;
}
