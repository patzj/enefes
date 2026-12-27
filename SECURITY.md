# Security Policy

## Supported versions

Security fixes target the latest release of `enefes`.

## Reporting vulnerabilities

[Report vulnerabilities privately on GitHub](https://github.com/patzj/enefes/security/advisories/new).
Include the affected versions, steps to reproduce, and potential impact.
Redact sensitive information and keep vulnerability details out of public issues.

## Security considerations

`enefes` does not encrypt NFSv2 or NFSv3 traffic. Use a trusted private network or a secure tunnel.

`AUTH_NONE` provides no credentials. With `AUTH_SYS`, the server trusts the user and group IDs supplied by the client.
Restrict access to trusted clients and use read-only exports.
