# Security

Runquor executes commands from local project folders. Only add projects and execute commands you trust. Formatting, tests and Git hooks can also execute project-supplied code. The VS Code integration requires workspace trust for execution and Git review/actions.

MCP is local to the VS Code extension. It uses authenticated loopback HTTP behind a stdio adapter and controls Runquor-owned processes. Never share local endpoint descriptors, session tokens or unredacted logs. The standalone desktop does not expose MCP.

## Reporting a vulnerability

Use the repository's **Security → Advisories → Report a vulnerability** if private vulnerability reporting is enabled. Otherwise, open an issue asking for a private contact **without posting exploit details, credentials or sensitive logs**. Do not put secrets in public issues or pull requests.

Security fixes target the latest release. Older releases are not maintained as separate security branches. Release installers are currently unsigned; SHA-256 checksums provide integrity checks, not proof of publisher identity.
