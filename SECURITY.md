# Security policy

## Supported versions

Only the latest release gets security fixes. Before `1.0.0`, that means the newest `0.x` release.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately through GitHub: go to the repository's **Security** tab → **Report a vulnerability**. Include what you found, how to reproduce it, and the impact you expect.

You'll get an acknowledgement within 7 days. Once a fix is released, you'll be credited in the advisory unless you'd rather not be.

## Areas we especially care about

The helper runs on users' machines and receives messages from the browser, so these matter most:

- the helper accepting input that makes it run unintended commands, or read or write files outside the chosen music folder
- other extensions or websites being able to talk to the helper (only CrateDigger's extension ID is allowed)
- the Spotify content script exposing data to the page or to other origins
