# md-deadlinks

Find broken links inside your Markdown files, without using the network.

It reads your `.md` files and checks every link that points inside the project:

| Code | What is wrong |
|---|---|
| `missing-file` | the linked file does not exist |
| `missing-image` | the image does not exist |
| `missing-anchor` | `#section` matches no heading in the target file |
| `wrong-case` | `docs/Install.md` is written, the file is `docs/install.md`. Works on Windows and macOS, breaks on Linux and on GitHub |
| `undefined-reference` | `[text][ref]` is used, `[ref]: ...` is never defined |
| `empty-link` | `[text]()` |
| `unused-definition` | a `[ref]: ...` nobody uses (only with `--unused`) |

Links to the web (`https:`, `mailto:` and so on) are counted and skipped. No request is ever made.

## Install

Needs Node.js 18 or newer. No dependencies.

```
npx github:gitwithkamran/md-deadlinks
```

Or clone the repository and run `node bin/md-deadlinks.js`.

## Usage

```
md-deadlinks                 # every Markdown file under the current folder
md-deadlinks README.md docs  # chosen files and folders
md-deadlinks --unused        # also report unused reference definitions
md-deadlinks --json          # machine-readable output
md-deadlinks --root .        # where links starting with "/" are resolved from
md-deadlinks --ignore vendor # skip a folder name (node_modules and .git are always skipped)
```

Output is one problem per line, `file:line:column  code  message`, so editors can jump to it:

```
README.md:6:3  missing-file  file not found: docs/setup.md
README.md:7:3  missing-anchor  no heading matches #configuration-options in install.md
README.md:10:3  wrong-case  letter case differs from the real file name: docs/Install.md

2 files, 13 local links checked, 2 external skipped, 6 problems
```

Exit code: `0` no problems, `1` problems found, `2` usage error.

## In CI

```yaml
- uses: actions/checkout@v4
- run: npx --yes github:gitwithkamran/md-deadlinks
```

## How anchors are matched

Headings are turned into anchors the way GitHub does it: lower case, punctuation removed, spaces to hyphens, and a repeated heading gets `-1`, `-2`. `<a id="...">` and `<a name="...">` also count. Links and headings inside code blocks and inline code are ignored.

## Limits

- It does not check web links. Use a network link checker for those.
- Anchors follow GitHub's rules. GitLab, Docusaurus and MkDocs build anchors slightly differently, so a few `missing-anchor` reports can be wrong there.
- Anchors are checked in Markdown targets only, not in HTML files.
- It reads Markdown with patterns, not a full parser. Unusual nesting (a link inside an HTML block inside a list, for example) may be missed.
- MDX components and custom heading ids (`## Title {#id}`) are not understood.

## How it was tested

`node --test` runs 14 tests: anchor rules, duplicate headings, code blocks, link forms, a fixture project with six planted problems, and the command line (exit codes, JSON, options). CI runs them on Linux and Windows with Node 18 and 22, then runs the tool on this README.

Not tested: macOS, very large repositories, non-GitHub anchor rules.

## Permissions

It only reads files under the paths you give it. It writes nothing and makes no network requests.

## License

MIT
