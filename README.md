# akshayjpatil.github.io

My open source projects, written as a software changelog: projects are major or minor releases and hobbies are patches. It is a static site built with [Astro](https://astro.build) and hosted on GitHub Pages at <https://akshayjpatil.github.io>.

## Run it locally

You need Node 22.23.4 or newer.

```sh
npm install
npm run dev
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run check` | Type-check the project |
| `npm test` | Run the unit tests |
| `npm run build` | Build the site into `dist/` |
| `npm run preview` | Serve the built site |
| `npm run test:e2e` | Run the browser tests |
| `npm run og` | Redraw `public/og.png`, the link preview image |

## Add a project or hobby

Add one Markdown file to `src/content/releases/`, named after its version, such as `2.1.0.md`. The version number says what it is:

| Entry | Version | Example |
| --- | --- | --- |
| Project that starts a new line of work | Major | `3.0.0.md` |
| Other open source project | Minor | `2.1.0.md` |
| Hobby | Patch | `2.0.1.md` |

```markdown
---
version: "2.1.0"
when: "Month and year"
title: "Project name"
summary: "One sentence about it."
links:
  - label: "GitHub"
    url: "https://github.com/akshayjpatil"
---

- One detail per bullet.
```

`links` and `image` (`src` and `alt`) are optional.

Put an entry's image in `src/assets/` and refer to it from the entry as `../../assets/name.png`:

```yaml
image:
  src: "../../assets/name.png"
  alt: "What the image shows"
```

The preview image shows the latest version, so run `npm run og` after adding an entry. After a new major release, also redraw the number in `public/favicon.svg`; a test fails until you do.

The name, role, city, footer links and articles are in `src/data/profile.ts`. The changes in the game at `/play/` are in `src/data/bumps.ts`.

The fighter jet game at the top of the home page is drawn with WebGPU and appears only in browsers that have it: its rules are in `src/lib/jet.ts` and its drawing code is in `src/jet/`.

Do not add a phone number or an email address anywhere in `src/` or `public/`.

## Deploy

Pushing to `main` tests, builds and publishes the site. Pull requests run the same tests without publishing.

GitHub Pages has to be set up once: in the repository, open Settings, then Pages, and set Source to "GitHub Actions".
