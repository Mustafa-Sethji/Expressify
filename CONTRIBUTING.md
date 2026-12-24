# Contributing to Expressify

Start with the [setup guide](README.md#run-your-own-instance) to run the application. Use a separate development database and your own credentials. To run the tests alone, install Node.js 22 or newer, run `npm ci`, then `npm test`. The suite starts a temporary MongoDB replica set and simulates provider responses. The first run may download MongoDB.

## Work on one change

1. Create a branch from the latest `main`. If you use a fork, push the branch to your fork.
2. Check the [source tree](FOLDER_STRUCTURE.md) for the relevant module. Add a regression test in `test/` for a bug fix.
3. Run `npm test`. If you changed Tailwind utilities, run `npm run tailwind:build` and include the generated CSS.
4. Review `git diff --cached` before committing. Leave credentials, uploads, database exports and personal data out of commits and screenshots.
5. Open a pull request describing the change, how to reproduce it and which checks you ran. Include before and after screenshots for visible changes.

## Updating the documentation

Keep [API examples](docs/API.md) in sync with the routes. To rebuild a chart, run the command on the first line of its Graphviz file from the project root. Check both the full-size image and the README preview.
