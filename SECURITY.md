# Is it safe?

You don't have to take my word for it. Here is what gets checked, and how to check it yourself.

## Checked on every change
- **[Our safety check](scripts/safety-check.mjs)** fails if the extension could send a request, load outside code, run on a site other than X, or ask for a new permission. It also looks for keys and passwords.
- **ClamAV**, a free virus scanner, scans the extension.
- **CodeQL**, GitHub's code scanner, looks for security mistakes.
- **GitHub secret scanning** blocks known kinds of keys before they get into the project.

The safety check and virus scan also run every Monday. See the [latest results](https://github.com/jenesh/reply-pacer/actions/workflows/safety.yml).

No scanner catches everything. The code is short and not compressed, so you can read it too.

## Check your download
From version 0.10.1, GitHub builds the zip from the code here and signs it. With the [GitHub command line tool](https://cli.github.com):

```
gh attestation verify reply-pacer.zip --repo jenesh/reply-pacer
```

Only download it from [this project's releases](https://github.com/jenesh/reply-pacer/releases).

## What it can access
- **storage:** saves your history and settings in your browser
- **alarms:** ends the cooldown on time
- **offscreen:** plays the sound
- **notifications:** optional, asked for only if you turn them on
- **x.com and twitter.com:** the only sites it runs on

## Found a problem?
Please [report it privately](https://github.com/jenesh/reply-pacer/security/advisories/new) so I can fix it before others see it.
